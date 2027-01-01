import { isDefined, isNotEmptyString, isNotEmptyArray } from '@rnw-community/shared';
import { LocaleEnum, type SessionIdType, type CommunityIdType, ClosesSchema, SessionStatusEnum } from '@rondo/contracts';
import { DbService, pendingAction, session, sentPoll, telegramPoll, auditLog, PendingActionStatusEnum } from '@rondo/db';
import { and, asc, eq, inArray, isNull, notExists, notInArray, sql, desc } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { ChatService } from '../../chat/service/chat.service.ts';
import { GroupSettingsService } from '../../community/service/group-settings.service.ts';
import { PollPostService } from '../../post/service/poll-post.service.ts';
import { isSettledPoll } from '../../post/util/is-settled-poll.util.ts';
import { closedStatuses } from '../../session/constant/closed-statuses.constant.ts';

import type { ApprovalType } from '../../chat/type/approval.type.ts';

const decodeCloses = Schema.decodeUnknownEffect(Schema.Struct({ closes: Schema.optional(ClosesSchema) }));

const action = 'poll.left_open';

export class PollClosureService extends Context.Service<PollClosureService>()('@rondo/core/PollClosureService', {
    make: Effect.gen(function* () {
        const groupSettingsService = yield* GroupSettingsService;
        const pollPostService = yield* PollPostService;
        const db = yield* DbService;
        const chatService = yield* ChatService;
        const auditService = yield* AuditService;

        // A cancelled game needs the ✅ of its cancellation. After a played one the ✅ of the poll and its forwards counts
        const closureApproval = Effect.fn('PollClosureService.closureApproval')(function* (sessionId: SessionIdType) {
            const [game] = yield* db.select().from(session).where(eq(session.id, sessionId));
            const approver = isDefined(game) ? yield* groupSettingsService.approverOf(game.communityId) : Option.none();
            const poll = yield* pollPostService.openOf(sessionId);

            if (!isDefined(game) || Option.isNone(approver) || Option.isNone(poll)) {
                return null;
            }

            const { tgUserId } = approver.value;
            const { pollId } = poll.value;
            const decided = yield* db
                .select({
                    kind: pendingAction.kind,
                    payload: pendingAction.payload,
                    chatId: sql<string | null>`${pendingAction.payload} ->> 'chatId'`,
                    pollId: sql<string | null>`${pendingAction.result} ->> 'pollId'`
                })
                .from(pendingAction)
                .where(
                    and(
                        eq(pendingAction.status, PendingActionStatusEnum.CONFIRMED),
                        sql`coalesce(${pendingAction.approverTgUserId}, ${pendingAction.requestedByTgUserId}) = ${tgUserId}`,
                        sql`coalesce(${pendingAction.payload} ->> 'sessionId', ${pendingAction.result} ->> 'sessionId') = ${sessionId}`
                    )
                )
                .orderBy(desc(pendingAction.decidedAt));
            const cancellation = decided.find(({ kind }) => kind === 'cancel_session');
            const cancelled = isDefined(cancellation)
                ? yield* decodeCloses(cancellation.payload).pipe(
                      Effect.catch(() => Effect.logWarning('poll_closure_invalid', { sessionId }).pipe(Effect.as(null)))
                  )
                : null;
            const posted: typeof ClosesSchema.Type = {
                pollIds: [pollId],
                chatIds: decided.flatMap(entry => (entry.pollId === pollId && isDefined(entry.chatId) ? [entry.chatId] : []))
            };
            const closes = game.status === SessionStatusEnum.CANCELLED ? cancelled?.closes : posted;

            return { _tag: 'approver', tgUserId, closes } as const;
        });

        // The groups whose poll could not be closed because nothing may be written there
        const close = Effect.fn('PollClosureService.close')(function* (
            sessionId: SessionIdType,
            approval: ApprovalType | null,
            locale: LocaleEnum = LocaleEnum.UK
        ) {
            const open = yield* db
                .select()
                .from(telegramPoll)
                .where(and(eq(telegramPoll.sessionId, sessionId), sentPoll, isNull(telegramPoll.closedAt)));
            const kept: boolean[] = [];

            for (const poll of open) {
                const outcome = yield* chatService
                    .write({
                        target: { chatId: poll.chatId, topicId: null },
                        approval,
                        content: { _tag: 'stop_poll', messageId: poll.messageId }
                    })
                    .pipe(
                        Effect.catchIf(
                            error => error._tag === 'TelegramApiError' && isSettledPoll(error.description),
                            () => Effect.void
                        ),
                        Effect.as({ isSettled: true, isKept: false }),
                        Effect.tapError(error => Effect.logWarning('[poll] not closed', causeCodes(error))),
                        Effect.catchTags({
                            ActionFailedError: () => Effect.succeed({ isSettled: false, isKept: true }),
                            TelegramApiError: () => Effect.succeed({ isSettled: false, isKept: false })
                        })
                    );
                kept.push(outcome.isKept);

                if (outcome.isSettled) {
                    const closedAt = yield* DateTime.nowAsDate;
                    yield* db.update(telegramPoll).set({ closedAt }).where(eq(telegramPoll.pollId, poll.pollId));
                }
            }

            const chatIds = kept.includes(true) ? yield* pollPostService.chatsOf(sessionId) : [];
            return yield* pollPostService.titlesOfChats(
                chatIds.map(chatId => `${chatId}`),
                locale
            );
        });

        const requireClosed = Effect.fn('PollClosureService.requireClosed')(function* (sessionId: SessionIdType, approval: ApprovalType) {
            yield* close(sessionId, approval);
            const open = yield* pollPostService.openOf(sessionId);

            if (Option.isSome(open)) {
                return yield* ActionFailedError.make({ failure: { code: 'poll_not_closed' } });
            }

            return sessionId;
        });

        // The games whose poll the gate kept open, as far as the time reached. Once the approver has the button, only a tap closes it
        const closeFinished = Effect.fn('PollClosureService.closeFinished')(function* (budgetMs: number) {
            const told = db
                .select({ id: pendingAction.id })
                .from(pendingAction)
                .where(
                    and(
                        eq(pendingAction.kind, 'close_poll'),
                        notInArray(pendingAction.status, [PendingActionStatusEnum.FAILED, PendingActionStatusEnum.EXPIRED]),
                        sql`${pendingAction.payload} ->> 'sessionId' = ${session.id}::text`
                    )
                );
            const games = yield* db
                .selectDistinct({ sessionId: telegramPoll.sessionId })
                .from(telegramPoll)
                .innerJoin(session, eq(session.id, telegramPoll.sessionId))
                .where(and(sentPoll, isNull(telegramPoll.closedAt), inArray(session.status, closedStatuses), notExists(told)))
                .orderBy(asc(telegramPoll.sessionId));
            const left: SessionIdType[] = [];

            yield* Effect.gen(function* () {
                for (const { sessionId } of games) {
                    const approval = yield* closureApproval(sessionId);
                    const kept = yield* close(sessionId, approval);
                    left.push(...(isNotEmptyString(kept) ? [sessionId] : []));
                }
            }).pipe(Effect.timeoutOption(budgetMs));

            return left;
        });

        const claimNotice = Effect.fn('PollClosureService.claimNotice')(function* (communityId: CommunityIdType, sessionId: SessionIdType) {
            return yield* db.withCommunityLock(
                { id: communityId },
                Effect.gen(function* () {
                    const told = yield* db
                        .select({ id: auditLog.id })
                        .from(auditLog)
                        .where(and(eq(auditLog.entityType, 'session'), eq(auditLog.entityId, sessionId), eq(auditLog.action, action)));

                    if (isNotEmptyArray(told)) {
                        return false;
                    }

                    yield* auditService.record({ communityId, actorPersonId: null, action, entityType: 'session', entityId: sessionId });

                    return true;
                })
            );
        });

        return { close, requireClosed, closeFinished, claimNotice };
    })
}) {
    static readonly layer = Layer.effect(PollClosureService, PollClosureService.make);
}
