import { isString, isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, type CommunityIdType, type ActionResultSchema, PollChoiceEnum } from '@rondo/contracts';
import { DbService, messageRef, telegramPoll, MessagePurposeEnum, requireStored, gamePost, GamePostKindEnum } from '@rondo/db';
import { pollWait } from '@rondo/telegram';
import { and, eq, isNull, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { requestLeaseMs } from '../../@generic/constant/request-lease-ms.constant.ts';
import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { blocked } from '../../@generic/util/blocked.util.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { ChatService } from '../../chat/service/chat.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { previewOf } from '../util/preview-of.util.ts';

import { PlayerListService } from './player-list.service.ts';
import { PollTemplateService } from './poll-template.service.ts';
import { SeatService } from './seat.service.ts';
import { SignupNoticeService } from './signup-notice.service.ts';

type GroupWrite = Parameters<ChatService['Service']['write']>[0];

interface PublishPollInput<PrepareFailure, PrepareRequirements, SettleFailure, SettleRequirements> {
    readonly communityId: CommunityIdType;
    readonly group: GroupWrite['target'];
    readonly approval: NonNullable<GroupWrite['approval']>;
    readonly note: string | null | undefined;
    readonly approvedSummary: string | null;
    readonly prepare: SessionIdType | Effect.Effect<SessionIdType, PrepareFailure, PrepareRequirements>;
    readonly settle: (
        result: Required<Extract<typeof ActionResultSchema.Type, { readonly messageId: number }>>
    ) => Effect.Effect<void, SettleFailure, SettleRequirements>;
}

export class PollService extends Context.Service<PollService>()('@rondo/core/PollService', {
    make: Effect.gen(function* () {
        const playerListService = yield* PlayerListService;
        const notices = yield* SignupNoticeService;
        const seatService = yield* SeatService;
        const chatService = yield* ChatService;
        const db = yield* DbService;
        const sessionService = yield* SessionService;
        const pollTemplateService = yield* PollTemplateService;

        const publish = Effect.fn('PollService.publish')(function* <
            SettleFailure,
            SettleRequirements,
            PrepareFailure = never,
            PrepareRequirements = never
        >(input: PublishPollInput<PrepareFailure, PrepareRequirements, SettleFailure, SettleRequirements>) {
            const { group: target, approval } = input;
            const { chatId } = target;
            let sentMessage: number | null = null;
            const receipt = { written: false, seated: false };

            const uncertain = ActionFailedError.make({ failure: { code: 'result_uncertain' } });
            const claim = Effect.gen(function* () {
                const sessionId = isString(input.prepare) ? input.prepare : yield* input.prepare;

                const open = yield* seatService.lockSession(sessionId);

                if (open._tag === 'None') {
                    return yield* ActionFailedError.make({ failure: { code: 'game_over' } });
                }

                const now = yield* DateTime.nowAsDate;
                const [existing] = yield* db
                    .select()
                    .from(telegramPoll)
                    .where(and(eq(telegramPoll.sessionId, sessionId), isNull(telegramPoll.closedAt)));

                if (isDefined(existing)) {
                    // A worker that died after sending cannot tell us whether the poll arrived
                    if (existing.messageId === 0 && now.getTime() - existing.createdAt.getTime() >= requestLeaseMs) {
                        yield* db.delete(telegramPoll).where(eq(telegramPoll.pollId, existing.pollId));
                        return 'abandoned' as const;
                    }
                    return yield* ActionFailedError.make({ failure: { code: 'poll_open' } });
                }

                const game = yield* sessionService.require(input.communityId, sessionId);

                if (game.startsAt <= now) {
                    return yield* ActionFailedError.make({ failure: { code: 'time_passed' } });
                }

                const poll = yield* pollTemplateService.format(input.communityId, game, input.note);

                if (isDefined(input.approvedSummary) && input.approvedSummary.split('\n\n').slice(1).join('\n\n') !== previewOf(poll)) {
                    return yield* ActionFailedError.make({ failure: { code: 'preview_changed' } });
                }

                // Message zero reserves the slot until Telegram returns the real identifiers
                const [reserved] = yield* db
                    .insert(telegramPoll)
                    .values({
                        sessionId,
                        chatId,
                        pollId: sql`gen_random_uuid()::text`,
                        messageId: 0,
                        createdAt: now,
                        options: [PollChoiceEnum.IN, PollChoiceEnum.OUT]
                    })
                    .returning({ token: telegramPoll.pollId });
                return { sessionId, poll, game, version: open.value.version, token: yield* requireStored(reserved?.token) };
            });
            const recover = Effect.fn('PollService.recover')(function* (sent: number) {
                const saved = yield* db
                    .select({ sessionId: telegramPoll.sessionId })
                    .from(telegramPoll)
                    .where(and(eq(telegramPoll.chatId, chatId), eq(telegramPoll.messageId, sent)))
                    .pipe(
                        Effect.tapError(error => Effect.logWarning('[poll] recovery failed', causeCodes(error))),
                        Effect.mapError(() => uncertain)
                    );

                if (isNotEmptyArray(saved)) {
                    return { sessionId: saved[0].sessionId, messageId: sent };
                }

                // Only the commit can have failed, and it may still go through
                if (receipt.written) {
                    return yield* uncertain;
                }

                const stopped = yield* chatService.write({ target, approval, content: { _tag: 'stop_poll', messageId: sent } }).pipe(
                    Effect.tapCause(cause => Effect.logWarning('[poll] unsaved poll not closed', causeCodes(cause))),
                    Effect.exit
                );

                return yield* ActionFailedError.make({
                    failure: { code: stopped._tag === 'Success' ? 'poll_unsaved_closed' : 'poll_unsaved_open' }
                });
            });

            const deliver = Effect.fn('PollService.deliver')(function* (restore: typeof Effect.interruptible) {
                const reserved = yield* db.transaction(() => claim);
                if (reserved === 'abandoned') {
                    return yield* uncertain;
                }
                const { sessionId, token, poll, game, version } = reserved;
                const owned = and(eq(telegramPoll.pollId, token), eq(telegramPoll.messageId, 0));
                const release = db
                    .transaction(() =>
                        Effect.gen(function* () {
                            yield* seatService.lockSession(sessionId);
                            const [removed] = yield* db.delete(telegramPoll).where(owned).returning({ id: telegramPoll.sessionId });
                            if (isDefined(removed) && !isString(input.prepare)) {
                                yield* sessionService.undoCreation(sessionId, version);
                            }
                        })
                    )
                    .pipe(Effect.catchCause(error => Effect.logWarning('poll_release_failed', causeCodes(error), { sessionId })));
                const save = Effect.fn('PollService.save')(function* (messageId: number, pollId: string) {
                    const open = yield* seatService.lockSession(sessionId);
                    if (open._tag === 'None' || open.value.version !== version || game.startsAt <= (yield* DateTime.nowAsDate)) {
                        return yield* ActionFailedError.make({ failure: { code: 'preview_changed' } });
                    }
                    const [saved] = yield* db
                        .update(telegramPoll)
                        .set({ pollId, messageId })
                        .where(and(owned, isNull(telegramPoll.closedAt), eq(telegramPoll.chatId, chatId)))
                        .returning({ id: telegramPoll.pollId });
                    if (!isDefined(saved)) {
                        return yield* uncertain;
                    }
                    yield* db
                        .insert(messageRef)
                        .values({ chatId, messageId, purpose: MessagePurposeEnum.POLL, entityType: 'session', entityId: sessionId })
                        .onConflictDoNothing();
                    if (chatId < 0n) {
                        yield* db
                            .insert(gamePost)
                            .values({ sessionId, kind: GamePostKindEnum.LIST, ...target })
                            .onConflictDoUpdate({
                                target: [gamePost.sessionId, gamePost.kind],
                                set: target,
                                setWhere: isNull(gamePost.status)
                            });
                        receipt.seated = yield* notices.seatWeekly(game);
                    }
                    yield* input.settle({ sessionId, messageId, pollId });
                    receipt.written = true;
                    return { sessionId, messageId };
                });
                const send = Effect.gen(function* () {
                    const { messageId, pollId } = yield* chatService.write({
                        target,
                        approval,
                        content: { _tag: 'poll', poll, sessionId },
                        options: pollWait
                    });
                    sentMessage = messageId;
                    return yield* db.transaction(() => save(messageId, pollId)).pipe(Effect.retry({ while: blocked, times: 2 }));
                });

                return yield* restore(send).pipe(
                    Effect.catchCause(cause =>
                        Effect.gen(function* () {
                            const sent = sentMessage;
                            if (!isDefined(sent)) {
                                return yield* Effect.failCause(cause);
                            }

                            yield* Effect.logError('[poll] sent but not saved', causeCodes(cause));
                            return yield* recover(sent).pipe(Effect.timeoutOrElse({ duration: '5 seconds', orElse: () => uncertain }));
                        }).pipe(Effect.ensuring(release))
                    )
                );
            });
            const result = yield* Effect.uninterruptibleMask(deliver);
            if (chatId < 0n) {
                const now = yield* DateTime.nowAsDate;
                if (receipt.seated) {
                    yield* notices
                        .markWeekly(result.sessionId, now)
                        .pipe(Effect.catchCause(cause => Effect.logWarning('weekly_draft_update_failed', causeCodes(cause))));
                }
                yield* playerListService
                    .publishPost({ sessionId: result.sessionId, target, approval, now })
                    .pipe(Effect.catchCause(cause => Effect.logWarning('[list] not published', causeCodes(cause))));
                yield* chatService
                    .write({ target, approval, content: { _tag: 'pin', messageId: result.messageId } })
                    .pipe(Effect.catch(error => Effect.logInfo('[poll] not pinned', causeCodes(error))));
            }

            return result;
        });

        return { publish };
    })
}) {
    static readonly layer = Layer.effect(PollService, PollService.make);
}
