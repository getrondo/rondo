import { expect, layer } from '@effect/vitest';
import { MembershipStatusEnum, SessionStatusEnum, type SessionIdType } from '@rondo/contracts';
import { PersonMergeService, SeatService, SignupNoticeService, SignupService, TelegramAccountService } from '@rondo/core';
import { DbService, requireStored, session, signupPreference, signupNotice, telegramAccount, telegramPoll, community } from '@rondo/db';
import { TelegramApiError, TelegramService } from '@rondo/telegram';
import { recordTelegram, refusal, type TelegramRecorderInterface } from '@rondo/telegram/testing';
import { eq, inArray, isNull, and } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import * as TestClock from 'effect/testing/TestClock';

import { SignupDeliveryService } from '../../src/notice/service/signup-delivery.service.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { listGame } from '../@generic/util/list-game.util.ts';
import { nextPoll } from '../@generic/util/next-poll.util.ts';
import { signupPlayer } from '../@generic/util/signup-player.util.ts';

const friday = 'Граю щоп’ятниці';
const call = 'Клич, коли';
const due = Date.parse('2026-11-27T15:00:00Z');
const week = 7 * 86_400_000;
const vote = (id: number, pollId: string, option = 1) =>
    deliver({
        poll_answer: { poll_id: pollId, user: { id, first_name: 'Voter', is_bot: false }, option_ids: [option], option_persistent_ids: [] }
    });
const regular = Effect.fn('Test.regular')(function* (recorder: TelegramRecorderInterface, id: number) {
    const seed = yield* seasonFixture.seedSeason(`delivery-${id}`, { adminId: id, groupChatId: -id });
    const player = yield* signupPlayer(recorder, seed.communityId, id * 100);
    yield* player.tap(friday);
    const sessionId = yield* nextPoll(seed, id, 0);
    return { ...seed, player, sessionId };
});
const played = Effect.fn('Test.played')(function* (...ids: SessionIdType[]) {
    const db = yield* DbService;
    yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(inArray(session.id, ids));
});
const failed = (isUncertain: boolean) =>
    TelegramApiError.make({
        method: 'sendMessage',
        description: 'failed',
        isUncertain,
        isRateLimited: false,
        retryAfterSeconds: null
    });

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('signup delivery', it => {
    it.effect('counts three invitations answered by poll from another account', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const delivery = yield* SignupDeliveryService;
            const seed = yield* seasonFixture.seedSeason('helpers-vote', { adminId: 8511, groupChatId: -8511 });
            const player = yield* signupPlayer(recorder, seed.communityId, 851_101);
            yield* player.tap(call);
            yield* db.insert(telegramAccount).values({ tgUserId: 851_102n, personId: player.personId, firstName: 'Other' });
            const admin = yield* signupPlayer(recorder, seed.communityId, 8511);
            for (const n of [0, 1, 2]) {
                const id = yield* nextPoll(seed, 8511, n);
                const time = due + n * week;
                yield* testClock.setNow(time);
                yield* delivery.tick(new Date(time));
                yield* admin.tap('Покликати');
                yield* vote(851_102, id);
                yield* played(id);
            }
            yield* delivery.tick(new Date(due + 3 * week));
            expect(player.seen().filter(row => row.text.includes('Виручиш'))).toHaveLength(3);
            expect(yield* db.select().from(signupPreference).where(eq(signupPreference.personId, player.personId))).toHaveLength(1);
        })
    );

    it.effect('keeps the seat after a lost response and accepts the first private tap', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const delivery = yield* SignupDeliveryService;
            const seats = yield* SeatService;
            const { player, sessionId } = yield* regular(recorder, 8512);
            yield* delivery.enroll(sessionId).pipe(
                Effect.updateService(TelegramService, telegram => ({
                    ...telegram,
                    call: (method, request, options) =>
                        telegram
                            .call(method, request, options)
                            .pipe(Effect.tap(() => (method === 'sendMessage' ? Effect.fail(failed(true)) : Effect.void)))
                }))
            );
            const note = player.screen();
            yield* testClock.setNow(due);
            yield* delivery.tick(new Date(due));
            expect(player.seen()).toHaveLength(2);
            expect(yield* seats.taken(sessionId)).toBe(1);
            const row = () => db.select().from(signupNotice).where(eq(signupNotice.sessionId, sessionId));
            expect(yield* row()).toMatchObject([{ messageId: null, refused: false }]);
            yield* player.tap('Пропустити');
            expect(yield* row()).toMatchObject([{ messageId: note.id, skipped: true }]);
            expect(yield* seats.taken(sessionId)).toBe(0);
        })
    );

    it.effect('keeps a claim after a crash and excludes switches enabled after the poll', () =>
        recordTelegram(function* ({ recorder }) {
            const notices = yield* SignupNoticeService;
            const seats = yield* SeatService;
            const { sessionId, player, communityId } = yield* regular(recorder, 8513);
            yield* testClock.advanceNow(1000);
            const late = yield* signupPlayer(recorder, communityId, 851_301);
            yield* late.tap(friday);
            const now = new Date(due);
            yield* notices.catchUp(sessionId, now);
            const [item] = yield* notices.pending(sessionId);
            const notice = yield* requireStored(item);
            yield* notices.start(notice, now);
            yield* testClock.setNow(due);
            yield* (yield* SignupDeliveryService).tick(now);
            expect(player.seen()).toHaveLength(1);
            expect(late.seen()).toHaveLength(1);
            expect(yield* seats.taken(sessionId)).toBe(1);
        })
    );

    it.effect('promotes and mentions a waiting voter after a refused weekly message', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const seats = yield* SeatService;
            const { sessionId } = yield* regular(recorder, 8514);
            yield* db.update(session).set({ capacityMin: 1, capacityMax: 1 }).where(eq(session.id, sessionId));
            yield* (yield* SignupNoticeService).catchUp(sessionId, new Date(due));
            yield* vote(851_401, sessionId, 0);
            expect((yield* seats.players(sessionId)).waiting).toHaveLength(1);
            let refused = false;
            yield* (yield* SignupDeliveryService).deliver(sessionId).pipe(
                Effect.updateService(TelegramService, telegram => ({
                    ...telegram,
                    call: (method, request, options) => {
                        if (method === 'sendMessage' && !refused) {
                            refused = true;
                            return Effect.fail(failed(false));
                        }
                        return telegram.call(method, request, options);
                    }
                }))
            );
            expect((yield* seats.players(sessionId)).signed.map(row => row.displayName)).toEqual(['Voter']);
            expect(recorder.calls.some(row => row.payload.chat_id === -8514 && JSON.stringify(row.payload).includes('851401'))).toBe(true);
        })
    );

    it.effect('ignores a no-show the organizer undid before the game was played', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const signup = yield* SignupService;
            const delivery = yield* SignupDeliveryService;
            const { communityId, sessionId, player } = yield* regular(recorder, 8515);
            yield* delivery.enroll(sessionId);
            const change = { communityId, sessionId, actorPersonId: null };
            yield* signup.toggleNoShow(change, player.personId);
            yield* delivery.tick(new Date(due));
            yield* signup.toggleNoShow(change, player.personId);
            yield* played(sessionId);
            yield* delivery.tick(new Date(testClock.kickOff));
            expect(yield* db.select().from(signupPreference).where(eq(signupPreference.personId, player.personId))).toHaveLength(1);
        })
    );

    it.effect('counts a no before seating once and lets a later yes reset the streak', () =>
        recordTelegram(function* ({ recorder }) {
            const delivery = yield* SignupDeliveryService;
            const game = yield* regular(recorder, 8516);
            for (const n of [0, 1, 2, 3]) {
                const id = n === 0 ? game.sessionId : yield* nextPoll(game, 8516, n);
                yield* vote(851_600, id);
                yield* delivery.enroll(id);
                if (n === 1) {
                    yield* vote(851_600, id, 0);
                }
                yield* played(id);
                yield* delivery.tick(new Date(testClock.kickOff + n * week));
                expect(game.player.screen().text.includes('Два пропуски')).toBe(n === 3);
            }
        })
    );

    it.effect('allows the seventh helper after six blocked chats and merges duplicate preferences and notices', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId, admin, sessionId } = yield* listGame(recorder, 8517, 10);
            const players = [];
            for (let i = 1; i <= 7; i += 1) {
                const player = yield* signupPlayer(recorder, communityId, 851_700 + i);
                yield* player.tap(call);
                players.push(player);
            }
            yield* testClock.setNow(due);
            yield* admin.type('/games');
            recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden'));
            yield* admin.tap('Покликати');
            recorder.failures.delete('sendMessage');
            expect(admin.labels().flat()).toContain('✅ Покликати помічників');
            yield* admin.tap('Покликати');
            expect(players.filter(player => player.seen().length === 2)).toHaveLength(1);
            const attempts = yield* db.select().from(signupNotice).where(eq(signupNotice.sessionId, sessionId));
            expect(attempts.filter(row => row.refused)).toHaveLength(6);
            const [first, second] = attempts.filter(row => row.refused);
            yield* (yield* PersonMergeService).merge({
                communityId,
                fromPersonId: yield* requireStored(first?.personId),
                intoPersonId: yield* requireStored(second?.personId),
                actorPersonId: null
            });
            expect(yield* db.select().from(signupPreference).where(eq(signupPreference.communityId, communityId))).toHaveLength(6);
            expect(yield* db.select().from(signupNotice).where(eq(signupNotice.sessionId, sessionId))).toHaveLength(6);
        })
    );

    it.effect('rejects invitations after a kickoff change, closed poll, departure or deletion', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const seats = yield* SeatService;
            const { communityId, admin, sessionId } = yield* listGame(recorder, 8518, 10);
            const player = yield* signupPlayer(recorder, communityId, 851_801);
            const left = yield* signupPlayer(recorder, communityId, 851_802);
            const closed = yield* signupPlayer(recorder, communityId, 851_803);
            const deleted = yield* signupPlayer(recorder, communityId, 851_804);
            for (const helper of [player, left, closed, deleted]) {
                yield* helper.tap(call);
            }
            yield* testClock.setNow(due);
            yield* admin.type('/games');
            yield* admin.tap('Покликати');
            yield* (yield* TelegramAccountService).syncMember(communityId, { id: 851_802n, firstName: 'Left' }, MembershipStatusEnum.LEFT);
            yield* left.tap('✅ Граю');
            expect(recorder.calls.findLast(row => row.method === 'answerCallbackQuery')?.payload.text).toContain('вже не діє');
            yield* db
                .update(session)
                .set({ startsAt: new Date(due + week), endsAt: null })
                .where(eq(session.id, sessionId));
            yield* player.tap('✅ Граю');
            expect(player.screen().text).toContain('Час гри змінився.');
            expect(player.screen().text).toContain('проголосуй в опитуванні');
            yield* db
                .update(session)
                .set({ startsAt: new Date(due + 3 * 3_600_000) })
                .where(eq(session.id, sessionId));
            yield* db
                .update(telegramPoll)
                .set({ closedAt: new Date(due) })
                .where(eq(telegramPoll.sessionId, sessionId));
            yield* closed.tap('✅ Граю');
            expect(closed.screen().text).toContain('завершено');
            expect(yield* seats.taken(sessionId)).toBe(0);
            yield* db.delete(session).where(eq(session.id, sessionId));
            yield* deleted.tap('✅ Граю');
            expect(recorder.calls.findLast(row => row.method === 'answerCallbackQuery')?.payload.text).toContain('вже не діє');
        })
    );

    it.effect('uses the community poll labels in a private answer', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId, sessionId, player } = yield* regular(recorder, 8519);
            yield* db
                .update(community)
                .set({ settings: { poll: { question: 'Гра?', answers: ['Виходжу', 'Пас'] } } })
                .where(eq(community.id, communityId));
            yield* (yield* SignupDeliveryService).enroll(sessionId);
            yield* vote(851_900, sessionId, 0);
            yield* player.tap('Пропустити');
            expect(player.screen().text).toContain('«Виходжу»');
        })
    );

    it.effect('seats thirty players before slow Telegram sends and continues only unclaimed notes', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const seats = yield* SeatService;
            const delivery = yield* SignupDeliveryService;
            const seed = yield* seasonFixture.seedSeason('delivery-slow', { adminId: 8520, groupChatId: -8520 });
            for (let i = 1; i <= 30; i += 1) {
                const player = yield* signupPlayer(recorder, seed.communityId, 852_000 + i);
                yield* player.tap(friday);
            }
            const id = yield* nextPoll(seed, 8520, 0);
            yield* db.update(session).set({ capacityMax: 30 }).where(eq(session.id, id));
            const first = yield* Deferred.make<boolean>();
            const now = new Date(testClock.thursdayMorning);
            const clock = yield* Layer.build(TestClock.layer());
            yield* Effect.gen(function* () {
                yield* TestClock.setTime(testClock.thursdayMorning);
                const fiber = yield* delivery.tick(now).pipe(
                    Effect.updateService(TelegramService, telegram => ({
                        ...telegram,
                        call: (method, request, options) =>
                            method === 'sendMessage'
                                ? Deferred.succeed(first, true).pipe(Effect.andThen(Effect.never))
                                : telegram.call(method, request, options)
                    })),
                    Effect.forkChild
                );
                yield* Effect.raceFirst(Deferred.await(first), Fiber.join(fiber));
                const taken = yield* seats.taken(id);
                expect(taken).toBe(30);
                yield* TestClock.adjust('21 seconds');
                yield* Fiber.join(fiber);
            }).pipe(Effect.provide(clock));
            const unclaimed = yield* db
                .select()
                .from(signupNotice)
                .where(and(eq(signupNotice.sessionId, id), isNull(signupNotice.claimedAt)));
            expect(unclaimed.length).toBeGreaterThanOrEqual(26);
            expect(unclaimed.length).toBeLessThan(30);
            yield* delivery.tick(now);
            expect(yield* seats.taken(id)).toBe(30);
            const notes = yield* db.select().from(signupNotice).where(eq(signupNotice.sessionId, id));
            expect(notes.filter(row => Boolean(row.messageId))).toHaveLength(unclaimed.length);
        })
    );
});
