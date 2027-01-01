import { layer, expect } from '@effect/vitest';
import { type SessionIdType, SessionStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { TelegramAccountService } from '@rondo/core';
import { DbService, telegramAccount, signup, session, membership } from '@rondo/db';
import { recordingTest, makeRecorder } from '@rondo/telegram/testing';
import { eq, and } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';

import type { Update } from 'grammy/types';

const voter = (id: number) => ({ id, is_bot: false as const, first_name: `Voter ${id}` });

const statusesOf = Effect.fn('test.statusesOf')(function* (sessionId: SessionIdType) {
    const db = yield* DbService;
    const rows = yield* db
        .select({ tgUserId: telegramAccount.tgUserId, status: signup.status })
        .from(signup)
        .innerJoin(telegramAccount, eq(telegramAccount.personId, signup.personId))
        .where(eq(signup.sessionId, sessionId))
        .orderBy(telegramAccount.tgUserId);

    return rows.map(row => `${row.tgUserId}:${row.status}`);
});

const answer = (pollId: string, id: number, optionIds: number[]): Omit<Update, 'update_id'> => ({
    poll_answer: { poll_id: pollId, user: voter(id), option_ids: optionIds, option_persistent_ids: [] }
});

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const postedGame = Effect.fn('test.postedGame')(function* ({
        slug,
        chatId,
        adminId,
        places
    }: {
        readonly slug: string;
        readonly chatId: number;
        readonly adminId: number;
        readonly places: string;
    }) {
        const db = yield* DbService;
        const { communityId } = yield* seasonFixture.seedSeason(slug, { groupChatId: chatId, adminId });
        const admin = conversation(recorder, adminNumbered(adminId));
        yield* admin.type('/newgame');
        yield* admin.tap('Макс. 22');
        yield* admin.type(places);
        yield* admin.tap('✅ Надіслати');
        const [game] = yield* db
            .select()
            .from(session)
            .where(and(eq(session.communityId, communityId), eq(session.localDate, '2026-11-27')));

        return { communityId, admin, pollId: recorded.lastPollId(recorder, chatId), sessionId: requiredId(game?.id) };
    });

    return { recorder, postedGame };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('votes through poll answers', it => {
    it.effect('counts poll answers: yes, no, change, withdraw, a new person and the waiting list with its mention', () =>
        record(function* ({ postedGame, recorder }) {
            const db = yield* DbService;
            const { communityId, pollId, sessionId } = yield* postedGame({ slug: 'votes-basic', chatId: -6001, adminId: 901, places: '2' });
            yield* deliver(answer(pollId, 9401, [0]));
            yield* deliver(answer(pollId, 9402, [1]));
            yield* deliver(answer(pollId, 9402, [0]));
            yield* deliver(answer(pollId, 9403, [0]));
            const full = yield* statusesOf(sessionId);
            yield* deliver(answer(pollId, 9401, []));
            const after = yield* statusesOf(sessionId);
            const mention = recorder.calls.findLast(call => call.method === 'sendMessage' && call.payload.chat_id === -6001)?.payload.text;
            const [member] = yield* db
                .select()
                .from(membership)
                .innerJoin(telegramAccount, eq(telegramAccount.personId, membership.personId))
                .where(and(eq(membership.communityId, communityId), eq(telegramAccount.tgUserId, 9403n)));

            expect(full).toEqual(['9401:in', '9402:in', '9403:waitlisted']);
            expect(after).toEqual(['9401:out', '9402:in', '9403:in']);
            expect(String(mention)).toContain('<a href="tg://user?id=9403">Voter 9403</a>');
            expect(member?.membership.status).toBe('active');
        })
    );

    it.effect('ignores an unknown poll, a repeated update and votes after the game is cancelled', () =>
        record(function* ({ postedGame }) {
            const db = yield* DbService;
            const { pollId, sessionId } = yield* postedGame({ slug: 'votes-ignored', chatId: -6002, adminId: 902, places: '5' });
            yield* deliver(answer('unknown-poll', 9501, [0]));
            const repeated = { update_id: 987_654, ...answer(pollId, 9502, [0]) };
            yield* deliver(repeated);
            yield* db.update(signup).set({ status: SignupStatusEnum.OUT }).where(eq(signup.sessionId, sessionId));
            yield* deliver(repeated);
            const repeatedOnce = yield* statusesOf(sessionId);
            yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, sessionId));
            yield* deliver(answer(pollId, 9503, [0]));

            expect(repeatedOnce).toEqual(['9502:out']);
            expect(yield* statusesOf(sessionId)).toEqual(['9502:out']);
        })
    );

    it.effect('gives the last place to one of two votes arriving together and counts two accounts of one person once', () =>
        record(function* ({ postedGame }) {
            const telegramAccountService = yield* TelegramAccountService;

            const db = yield* DbService;
            const { pollId, sessionId } = yield* postedGame({ slug: 'votes-race', chatId: -6003, adminId: 903, places: '1' });
            yield* Effect.all([deliver(answer(pollId, 9601, [0])), deliver(answer(pollId, 9602, [0]))], { concurrency: 2 });
            const raced = yield* statusesOf(sessionId);
            const personId = yield* telegramAccountService.upsert({ id: 9603n, firstName: 'Twin' });
            yield* db.insert(telegramAccount).values({ tgUserId: 9604n, personId, firstName: 'Twin second' });
            yield* deliver(answer(pollId, 9603, [0]));
            yield* deliver(answer(pollId, 9604, [0]));
            const rows = yield* db
                .select()
                .from(signup)
                .where(and(eq(signup.sessionId, sessionId), eq(signup.personId, personId)));

            expect(raced.toSorted()).toEqual(['9601:in', '9602:waitlisted']);
            expect(rows).toHaveLength(1);
        })
    );

    it.effect('applies poll answers in the order Telegram delivers them', () =>
        record(function* ({ postedGame }) {
            const { pollId, sessionId } = yield* postedGame({ slug: 'votes-order', chatId: -6004, adminId: 904, places: '5' });
            yield* deliver(answer(pollId, 9701, [0]));
            yield* deliver(answer(pollId, 9701, []));
            yield* deliver(answer(pollId, 9701, [1]));
            yield* deliver(answer(pollId, 9701, [0]));

            expect(yield* statusesOf(sessionId)).toEqual(['9701:in']);
        })
    );
});
