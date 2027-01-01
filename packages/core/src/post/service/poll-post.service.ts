import { isNotEmptyArray } from '@rnw-community/shared';
import { DbService, telegramPoll, pollForward, messageRef, telegramChat, MessagePurposeEnum } from '@rondo/db';
import { and, eq, isNull, sql, inArray } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { quoted } from '../../@generic/util/quoted.util.ts';

import type { LocaleEnum, SessionIdType, ClosesSchema } from '@rondo/contracts';

export class PollPostService extends Context.Service<PollPostService>()('@rondo/core/PollPostService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const hasOpenPoll = Effect.fn('PollPostService.hasOpenPoll')(function* (sessionId: SessionIdType) {
            const rows = yield* db
                .select({ pollId: telegramPoll.pollId })
                .from(telegramPoll)
                .where(and(eq(telegramPoll.sessionId, sessionId), isNull(telegramPoll.closedAt)))
                .limit(1);

            return isNotEmptyArray(rows);
        });

        // Groups the poll of a game is in: the original, recorded copies and forwards that may have arrived
        const chatsOf = Effect.fn('PollPostService.chatsOf')(function* (sessionId: SessionIdType) {
            const copies = yield* db
                .select({ chatId: messageRef.chatId })
                .from(messageRef)
                .where(and(eq(messageRef.entityId, sessionId), eq(messageRef.purpose, MessagePurposeEnum.POLL)));
            const polls = yield* db
                .select({ chatId: telegramPoll.chatId, forwardedTo: pollForward.chatId })
                .from(telegramPoll)
                .leftJoin(pollForward, eq(pollForward.pollId, telegramPoll.pollId))
                .where(eq(telegramPoll.sessionId, sessionId));
            const chatIds = [
                ...copies.map(({ chatId }) => chatId),
                ...polls.flatMap(({ chatId, forwardedTo }) => [chatId, forwardedTo ?? chatId])
            ];

            return [...new Set(chatIds)].filter(chatId => chatId < 0n);
        });

        const openOf = Effect.fn('PollPostService.openOf')(function* (sessionId: SessionIdType) {
            const [poll] = yield* db
                .select()
                .from(telegramPoll)
                .where(and(eq(telegramPoll.sessionId, sessionId), isNull(telegramPoll.closedAt)));

            return Option.fromNullishOr(poll);
        });

        const closureOf = Effect.fn('PollPostService.closureOf')(function* (sessionId: SessionIdType) {
            const poll = yield* openOf(sessionId);
            const chatIds = Option.isSome(poll) ? yield* chatsOf(sessionId) : [];

            return {
                pollIds: Option.toArray(poll).map(({ pollId }) => pollId),
                chatIds: chatIds.map(chatId => `${chatId}`).toSorted()
            } satisfies typeof ClosesSchema.Type;
        });

        const chatTitles = Effect.fn('PollPostService.chatTitles')(function* (chatIds: readonly string[]) {
            const rows = isNotEmptyArray(chatIds)
                ? yield* db
                      .select({ title: telegramChat.title })
                      .from(telegramChat)
                      .where(sql`${telegramChat.chatId}::text = any(${sql.param([...chatIds])}::text[])`)
                : [];

            return [...rows.map(({ title }) => title), ...(rows.length < chatIds.length ? [null] : [])];
        });

        const titlesOfChats = Effect.fn('PollPostService.titlesOfChats')(function* (chatIds: readonly string[], locale: LocaleEnum) {
            const titles = yield* chatTitles(chatIds);
            return titles.map(title => quoted(locale, title)).join(', ');
        });

        // Whether the poll closes where it is, or a group that is switched off or gone keeps it open
        const closureOutlook = Effect.fn('PollPostService.closureOutlook')(function* (
            closes: typeof ClosesSchema.Type | null | undefined,
            locale: LocaleEnum
        ) {
            const chatIds = closes?.chatIds ?? [];
            const where = yield* titlesOfChats(chatIds, locale);
            const open = yield* db
                .select({ chatId: telegramChat.chatId })
                .from(telegramChat)
                .where(and(eq(telegramChat.isPosting, true), inArray(telegramChat.chatId, chatIds.map(BigInt))));

            return { hasPoll: isNotEmptyArray([...(closes?.pollIds ?? [])]), isBlocked: open.length < chatIds.length, where };
        });

        return { hasOpenPoll, chatsOf, openOf, closureOf, chatTitles, titlesOfChats, closureOutlook };
    })
}) {
    static readonly layer = Layer.effect(PollPostService, PollPostService.make);
}
