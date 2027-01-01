import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { DbService, messageRef, session, telegramChat, pollForward, sentPoll, telegramPoll, MessagePurposeEnum } from '@rondo/db';
import { and, eq, isNull, asc, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { ChatService } from '../../chat/service/chat.service.ts';
import { PollPostService } from '../../post/service/poll-post.service.ts';

import type { GroupTargetInterface } from '../../@generic/interface/group-target.interface.ts';
import type { ApprovalType } from '../../chat/type/approval.type.ts';
import type { SessionIdType, CommunityIdType } from '@rondo/contracts';

const unique = (targets: readonly GroupTargetInterface[]) => [
    ...new Map(targets.map(({ chatId, topicId }): [bigint, GroupTargetInterface] => [chatId, { chatId, topicId }])).values()
];

export class PollAudienceService extends Context.Service<PollAudienceService>()('@rondo/core/PollAudienceService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const chatService = yield* ChatService;
        const polls = yield* PollPostService;

        const pollRefsOf = Effect.fn('PollAudienceService.pollRefsOf')(function* (sessionId: SessionIdType) {
            return yield* db
                .select({ chatId: messageRef.chatId, isPosting: telegramChat.isPosting, topicId: telegramChat.topicId })
                .from(messageRef)
                .innerJoin(session, eq(session.id, messageRef.entityId))
                .leftJoin(telegramChat, and(eq(telegramChat.chatId, messageRef.chatId), eq(telegramChat.communityId, session.communityId)))
                .where(and(eq(messageRef.entityId, sessionId), eq(messageRef.purpose, MessagePurposeEnum.POLL)))
                .orderBy(asc(messageRef.createdAt), asc(messageRef.messageId));
        });

        type PollRef = Effect.Success<ReturnType<typeof pollRefsOf>>[number];

        // Only groups still linked to the game's community and switched on, or a private chat the poll was sent to
        const writable = (rows: readonly PollRef[]) => unique(rows.filter(row => row.chatId > 0n || row.isPosting === true));

        const audience = Effect.fn('PollAudienceService.audience')(function* (sessionId: SessionIdType) {
            const rows = yield* pollRefsOf(sessionId);
            return writable(rows);
        });

        // A game that was never posted falls back, a posted game whose chats are all gone stays silent,
        // and the admin gets what a switched off group would have got
        const noticeTargets = Effect.fn('PollAudienceService.noticeTargets')(function* (
            sessionId: SessionIdType,
            fallback: readonly GroupTargetInterface[],
            admin: readonly GroupTargetInterface[]
        ) {
            const rows = yield* pollRefsOf(sessionId);

            if (!isNotEmptyArray(rows)) {
                return fallback;
            }

            return rows.some(row => row.isPosting === false) ? unique([...writable(rows), ...admin]) : writable(rows);
        });

        const recordCopy = Effect.fn('PollAudienceService.recordCopy')(function* (input: {
            readonly communityId: CommunityIdType;
            readonly pollId: string;
            readonly chatId: bigint;
            readonly messageId: number;
        }) {
            const [poll] = yield* db
                .select({ sessionId: telegramPoll.sessionId, communityId: session.communityId })
                .from(telegramPoll)
                .innerJoin(session, eq(session.id, telegramPoll.sessionId))
                .where(eq(telegramPoll.pollId, input.pollId));

            if (!isDefined(poll)) {
                return false;
            }

            if (poll.communityId === input.communityId) {
                yield* db
                    .insert(messageRef)
                    .values({
                        chatId: input.chatId,
                        messageId: input.messageId,
                        purpose: MessagePurposeEnum.POLL,
                        entityType: 'session',
                        entityId: poll.sessionId
                    })
                    .onConflictDoNothing();
            }

            return true;
        });

        const claimForward = Effect.fn('PollAudienceService.claimForward')(function* (
            pollId: string,
            target: GroupTargetInterface,
            resend: string | null
        ) {
            const claimedAt = yield* DateTime.nowAsDate;

            if (isDefined(resend)) {
                const retaken = yield* db
                    .update(pollForward)
                    .set({ claimedAt, token: sql`gen_random_uuid()` })
                    .where(
                        and(
                            eq(pollForward.pollId, pollId),
                            eq(pollForward.chatId, target.chatId),
                            isNull(pollForward.messageId),
                            eq(pollForward.token, resend)
                        )
                    )
                    .returning({ pollId: pollForward.pollId });

                return isNotEmptyArray(retaken) ? pollId : yield* ActionFailedError.make({ failure: { code: 'forward_uncertain' } });
            }

            const claimed = yield* db
                .insert(pollForward)
                .values({ pollId, chatId: target.chatId, topicId: target.topicId, claimedAt })
                .onConflictDoNothing()
                .returning({ pollId: pollForward.pollId });

            if (isNotEmptyArray(claimed)) {
                return pollId;
            }

            const [existing] = yield* db
                .select({ messageId: pollForward.messageId })
                .from(pollForward)
                .where(and(eq(pollForward.pollId, pollId), eq(pollForward.chatId, target.chatId)));

            return yield* ActionFailedError.make({
                failure: { code: isDefined(existing?.messageId) ? 'poll_already_in_chat' : 'forward_uncertain' }
            });
        });

        const claimOfToken = Effect.fn('PollAudienceService.claimOfToken')(function* (sessionId: SessionIdType, token: string) {
            const [claim] = yield* db
                .select({ chatId: pollForward.chatId, topicId: pollForward.topicId })
                .from(pollForward)
                .innerJoin(telegramPoll, eq(telegramPoll.pollId, pollForward.pollId))
                .where(and(eq(telegramPoll.sessionId, sessionId), eq(pollForward.token, token), isNull(pollForward.messageId)));

            return Option.fromNullishOr(claim);
        });

        const unknownForwardsOf = Effect.fn('PollAudienceService.unknownForwardsOf')(function* (sessionId: SessionIdType) {
            const rows = yield* db
                .select({ chatId: pollForward.chatId, token: pollForward.token })
                .from(pollForward)
                .innerJoin(telegramPoll, eq(telegramPoll.pollId, pollForward.pollId))
                .where(and(eq(telegramPoll.sessionId, sessionId), sentPoll, isNull(telegramPoll.closedAt), isNull(pollForward.messageId)));

            return rows;
        });

        const forward = Effect.fn('PollAudienceService.forward')(function* (
            sessionId: SessionIdType,
            target: GroupTargetInterface,
            {
                resend,
                pollId,
                approval
            }: { readonly resend: string | null; readonly pollId?: string | undefined; readonly approval: ApprovalType }
        ) {
            const open = yield* polls.openOf(sessionId);
            if (Option.isNone(open)) {
                return yield* ActionFailedError.make({ failure: { code: 'no_open_poll' } });
            }
            const poll = open.value;

            // The previewed poll goes out, never another one that took its place
            if (isDefined(pollId) && poll.pollId !== pollId) {
                return yield* ActionFailedError.make({ failure: { code: 'preview_changed' } });
            }

            const chats = yield* audience(sessionId);

            if (target.chatId < 0n && chats.some(chat => chat.chatId === target.chatId)) {
                return yield* ActionFailedError.make({ failure: { code: 'poll_already_in_chat' } });
            }

            const claim = and(eq(pollForward.pollId, poll.pollId), eq(pollForward.chatId, target.chatId));

            if (target.chatId < 0n) {
                yield* claimForward(poll.pollId, target, resend);
            }

            const content = { _tag: 'forward', fromChatId: poll.chatId, messageId: poll.messageId, sessionId } as const;
            const { messageId } = yield* chatService.write({ target, approval, content }).pipe(
                Effect.catch(error =>
                    Effect.gen(function* () {
                        if (error._tag === 'TelegramApiError' && error.isUncertain) {
                            return yield* ActionFailedError.make({ failure: { code: 'forward_uncertain' } });
                        }

                        yield* db.delete(pollForward).where(claim);

                        return yield* error;
                    })
                )
            );
            yield* db.update(pollForward).set({ messageId }).where(claim);
            yield* db
                .insert(messageRef)
                .values({ chatId: target.chatId, messageId, purpose: MessagePurposeEnum.POLL, entityType: 'session', entityId: sessionId })
                .onConflictDoNothing();
            yield* chatService
                .write({ target, approval, content: { _tag: 'pin', messageId } })
                .pipe(Effect.catch(error => Effect.logInfo('[poll] forward not pinned', causeCodes(error))));

            return { sessionId, messageId, pollId: poll.pollId };
        });

        return { audience, noticeTargets, recordCopy, claimOfToken, unknownForwardsOf, forward };
    })
}) {
    static readonly layer = Layer.effect(PollAudienceService, PollAudienceService.make);
}
