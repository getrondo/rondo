import { layer, expect } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { SessionStatusEnum } from '@rondo/contracts';
import { SeatService, SignupNoticeService, ErasureService, PersonMergeService } from '@rondo/core';
import { raceDatabaseUrl } from '@rondo/core/testing';
import { DbService, requireStored, session, signupNotice, signupPreference, telegramPoll } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Random from 'effect/Random';

import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { RaceMenuLayer } from '../@generic/layer/race-menu.layer.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { holdReply } from '../@generic/util/hold-reply.util.ts';
import { listGame } from '../@generic/util/list-game.util.ts';
import { nextPoll } from '../@generic/util/next-poll.util.ts';
import { signupPlayer } from '../@generic/util/signup-player.util.ts';
import { startUpdatesAt } from '../@generic/util/start-updates-at.util.ts';

const withoutPostgres = isEmptyString(raceDatabaseUrl);

const nextAdmin = Random.nextIntBetween(3_000_000, 3_900_000).pipe(Effect.tap(id => startUpdatesAt(id * 1000)));

layer(RaceMenuLayer, { timeout: 120_000, excludeTestServices: true })('private signup notices on Postgres', it => {
    it.effect.skipIf(withoutPostgres)('erases preferences and notices during weekly seating', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const notices = yield* SignupNoticeService;
            const erasure = yield* ErasureService;
            const adminId = yield* nextAdmin;
            const seed = yield* seasonFixture.seedSeason(`erase-seats-${adminId}`, { adminId, groupChatId: -adminId });
            const player = yield* signupPlayer(recorder, seed.communityId, adminId * 100);
            const { personId } = player;
            yield* player.tap('Граю щоп’ятниці');
            const sessionId = yield* nextPoll(seed, adminId, 0);
            const now = new Date(testClock.thursdayMorning);
            yield* Effect.all([notices.catchUp(sessionId, now), erasure.erase({ communityId: seed.communityId, personId })], {
                concurrency: 2
            });
            expect(yield* db.select().from(signupPreference).where(eq(signupPreference.personId, personId))).toHaveLength(0);
            expect(yield* db.select().from(signupNotice).where(eq(signupNotice.personId, personId))).toHaveLength(0);
        })
    );

    it.effect.skipIf(withoutPostgres)('moves a source-only switch during seating and preserves ownership of the automatic place', () =>
        recordTelegram(function* ({ recorder }) {
            const notices = yield* SignupNoticeService;
            const merge = yield* PersonMergeService;
            const seats = yield* SeatService;
            const adminId = yield* nextAdmin;
            const seed = yield* seasonFixture.seedSeason(`merge-seats-${adminId}`, { adminId, groupChatId: -adminId });
            const player = yield* signupPlayer(recorder, seed.communityId, adminId * 100);
            const target = yield* signupPlayer(recorder, seed.communityId, adminId * 100 + 1);
            yield* player.tap('Граю щоп’ятниці');
            const sessionId = yield* nextPoll(seed, adminId, 0);
            const now = new Date(testClock.thursdayMorning);
            const input = {
                communityId: seed.communityId,
                fromPersonId: player.personId,
                intoPersonId: target.personId,
                actorPersonId: null
            };
            yield* Effect.all([notices.catchUp(sessionId, now), merge.merge(input)], { concurrency: 2 });
            const [key] = yield* notices.pending(sessionId);
            expect(key?.personId).toBe(target.personId);
            const delivery = yield* notices.start(yield* requireStored(key), now);
            expect(delivery?.notice.tgUserId).toBe(BigInt(player.user.id));
            const result = yield* notices.answer(sessionId, { tgUserId: BigInt(player.user.id), messageId: 202, op: 'skip', now });
            expect(result?.status).toBe('skipped');
            expect(yield* seats.taken(sessionId)).toBe(0);
        })
    );

    it.effect.skipIf(withoutPostgres)('serializes two polls for the same day and ignores a cancelled game', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const notices = yield* SignupNoticeService;
            const seats = yield* SeatService;
            const adminId = yield* nextAdmin;
            const seed = yield* seasonFixture.seedSeason(`same-day-${adminId}`, { adminId, groupChatId: -adminId });
            const player = yield* signupPlayer(recorder, seed.communityId, adminId * 100);
            yield* player.tap('Граю щоп’ятниці');
            const left = yield* nextPoll(seed, adminId, 0);
            const right = yield* nextPoll({ ...seed, localTime: '21:00' }, adminId, 0);
            const now = new Date(testClock.thursdayMorning);
            yield* Effect.all([notices.catchUp(left, now), notices.catchUp(right, now)], { concurrency: 2 });
            expect((yield* seats.taken(left)) + (yield* seats.taken(right))).toBe(1);
            const rows = yield* db
                .select()
                .from(signupNotice)
                .where(and(eq(signupNotice.personId, player.personId), inArray(signupNotice.sessionId, [left, right])));
            expect(rows).toHaveLength(1);
            const first = yield* requireStored(rows[0]?.sessionId);
            const other = first === left ? right : left;
            yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, first));
            yield* notices.catchUp(other, now);
            expect(yield* seats.taken(other)).toBe(1);
        })
    );

    it.effect.skipIf(withoutPostgres)('shares the last seat between a helper and a voter without overbooking', () =>
        recordTelegram(function* ({ recorder }) {
            const seats = yield* SeatService;
            const adminId = yield* nextAdmin;
            const { admin, sessionId, communityId, vote } = yield* listGame(recorder, adminId, 1);
            const helper = yield* signupPlayer(recorder, communityId, adminId * 100 + 1);
            yield* helper.tap('⬜ Клич');
            yield* testClock.setNow(Date.parse('2026-11-27T15:00:00Z'));
            yield* admin.type('/games');
            yield* admin.tap('Покликати');
            yield* Effect.all([helper.tap('✅ Граю'), vote(2, 'Voter')], { concurrency: 2 });
            const roster = yield* seats.players(sessionId);
            expect(roster.signed).toHaveLength(1);
            expect(roster.waiting.some(row => row.personId === helper.personId)).toBe(false);
            expect(roster.waiting).toHaveLength(roster.signed[0]?.personId === helper.personId ? 1 : 0);
        })
    );

    it.effect.skipIf(withoutPostgres)('keeps a simultaneous no while seating weekly players', () =>
        recordTelegram(function* ({ recorder }) {
            const notices = yield* SignupNoticeService;
            const seats = yield* SeatService;
            const db = yield* DbService;
            const adminId = yield* nextAdmin;
            const seed = yield* seasonFixture.seedSeason(`during-seats-${adminId}`, { adminId, groupChatId: -adminId });
            const player = yield* signupPlayer(recorder, seed.communityId, adminId * 100);
            yield* player.tap('Граю щоп’ятниці');
            const sessionId = yield* nextPoll(seed, adminId, 0);
            const vote = deliver({ poll_answer: { poll_id: sessionId, user: player.user, option_ids: [1], option_persistent_ids: [] } });
            yield* Effect.all([notices.catchUp(sessionId, new Date(testClock.thursdayMorning)), vote], { concurrency: 2 });
            expect(yield* seats.taken(sessionId)).toBe(0);
            expect(yield* db.select().from(signupNotice).where(eq(signupNotice.sessionId, sessionId))).toHaveLength(1);
        })
    );

    it.effect.skipIf(withoutPostgres)('gives two invited helpers one last seat without queuing the other', () =>
        recordTelegram(function* ({ recorder }) {
            const seats = yield* SeatService;
            const adminId = yield* nextAdmin;
            const { admin, sessionId, communityId, vote } = yield* listGame(recorder, adminId, 2);
            yield* vote(1, 'First');
            const left = yield* signupPlayer(recorder, communityId, adminId * 100 + 2);
            const right = yield* signupPlayer(recorder, communityId, adminId * 100 + 3);
            yield* left.tap('⬜ Клич');
            yield* right.tap('⬜ Клич');
            yield* testClock.setNow(Date.parse('2026-11-27T15:00:00Z'));
            yield* admin.type('/games');
            yield* admin.tap('Покликати помічників');
            yield* Effect.all([left.tap('✅ Граю'), right.tap('✅ Граю')], { concurrency: 2 });
            const replies = [left.screen().text, right.screen().text];
            expect(replies.filter(text => text.includes('Ти в складі'))).toHaveLength(1);
            expect(replies.filter(text => text.includes('Місця вже зайняли'))).toHaveLength(1);
            expect((yield* seats.players(sessionId)).waiting).toHaveLength(0);
            expect(yield* seats.taken(sessionId)).toBe(2);
        })
    );

    it.effect.skipIf(withoutPostgres)('keeps a real vote during weekly enrollment while the private note is in flight', () =>
        recordTelegram(function* ({ recorder }) {
            const seats = yield* SeatService;
            const adminId = yield* nextAdmin;
            const { communityId } = yield* seasonFixture.seedSeason(`during-weekly-${adminId}`, { adminId, groupChatId: -adminId });
            const admin = conversation(recorder, adminId);
            const player = yield* signupPlayer(recorder, communityId, adminId * 100);
            yield* player.tap('Граю щоп’ятниці');
            yield* admin.type('/newgame');
            const finish = yield* holdReply('sendMessage', admin.tap('✅ Надіслати'));
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            const sessionId = yield* requireStored(game?.id);
            const db = yield* DbService;
            const [poll] = yield* db.select().from(telegramPoll).where(eq(telegramPoll.sessionId, sessionId));
            const note = player.screen();
            expect(note.text).toContain('Ти в складі');
            yield* deliver({
                poll_answer: {
                    poll_id: yield* requireStored(poll?.pollId),
                    user: player.user,
                    option_ids: [0],
                    option_persistent_ids: []
                }
            });
            yield* finish();
            yield* player.tapOn(note, 'Пропустити');
            expect(yield* seats.taken(sessionId)).toBe(1);
            expect(yield* seats.roster(sessionId)).toHaveLength(1);
        })
    );
});
