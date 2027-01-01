import { layer, expect } from '@effect/vitest';
import { SportEnum, LocaleEnum, MembershipStatusEnum, SessionStatusEnum, PollChoiceEnum, SignupStatusEnum } from '@rondo/contracts';
import { ErasureService, SeatService, SignupService, TelegramAccountService } from '@rondo/core';
import { DbService, requireStored, activity, signupPreference, session, telegramPoll, signupNotice, SignupNoticeKindEnum } from '@rondo/db';
import { recordTelegram, refusal, type TelegramRecorderInterface } from '@rondo/telegram/testing';
import { and, inArray, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { SignupDeliveryService } from '../../src/notice/service/signup-delivery.service.ts';
import { runTeamsTick } from '../../src/update/task/run-teams-tick.task.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { gameGroup } from '../@generic/util/game-group.util.ts';
import { listGame } from '../@generic/util/list-game.util.ts';
import { nextPoll } from '../@generic/util/next-poll.util.ts';
import { offerSeason } from '../@generic/util/offer-season.util.ts';
import { signupPlayer } from '../@generic/util/signup-player.util.ts';

const friday = 'Граю щоп’ятниці';
const call = 'Клич, коли';
const kickoff = Date.parse('2026-11-27T18:00:00Z');
const due = kickoff - 3 * 3_600_000;
const tick = (time: number) => testClock.setNow(time).pipe(Effect.andThen(runTeamsTick(new Date(time))));

const weeklyGame = Effect.fn('Test.weeklyGame')(function* (recorder: TelegramRecorderInterface, id: number) {
    const { communityId, north } = yield* seasonFixture.seedSeason(`weekly-${id}`, { adminId: id, groupChatId: -id });
    const admin = conversation(recorder, id);
    const player = yield* signupPlayer(recorder, communityId, id * 100);
    yield* player.tap(friday);
    yield* admin.type('/newgame');
    yield* admin.tap('✅ Надіслати');
    const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
    const sessionId = yield* requireStored(game?.id);
    const vote = (option: number) =>
        testClock.advanceNow(3000).pipe(
            Effect.andThen(
                deliver({
                    poll_answer: {
                        poll_id: recorded.lastPollId(recorder, -id),
                        user: player.user,
                        option_ids: [option],
                        option_persistent_ids: []
                    }
                })
            )
        );
    return { player, admin, communityId, sessionId, north, vote, group: gameGroup(recorder, -id) };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('private signup notices', it => {
    it.effect('scopes one-tap switches to the active community and weekday and erases them', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const accounts = yield* TelegramAccountService;
            const erase = yield* ErasureService;
            const first = yield* seasonFixture.seedSeason('notice-one', { adminId: 8411, groupChatId: -8411 });
            const second = yield* seasonFixture.seedSeason('notice-two', { adminId: 8412, groupChatId: -8412 });
            const player = yield* signupPlayer(recorder, first.communityId, 840_001);
            const before = player.screen();
            yield* player.tap(call);
            expect(recorder.calls.findLast(item => item.method === 'answerCallbackQuery')?.payload.text).toContain('Три запрошення');
            yield* player.tapOn(before, call);
            expect(player.labels().flat()).toContain('✅ Клич, коли бракує гравців');
            yield* player.tap(call);
            yield* player.tap(friday);
            yield* player.tap(friday);
            expect(yield* db.select().from(signupPreference).where(eq(signupPreference.personId, player.personId))).toHaveLength(0);
            yield* player.tap(friday);
            yield* accounts.ensureMembership(second.communityId, player.personId);
            yield* nextPoll(second, 8412, 1);
            yield* player.type('/start');
            expect(player.labels().flat()).toContain(`⬜ ${friday}`);
            yield* player.tap('Інша група');
            expect(player.labels().flat()).toContain(`✅ ${friday}`);
            yield* player.tap('✅ Згадувати мої ігри');
            expect(player.labels().flat()).toContain(`✅ ${friday}`);
            yield* player.tap('Інша група');
            expect(player.labels().flat()).toContain('⬜ Згадувати мої ігри');
            expect(player.labels().at(-1)).toEqual(['🌐 Мова']);
            const firstGame = yield* nextPoll(first, 8411, 1);
            yield* (yield* SignupDeliveryService).enroll(firstGame);
            expect(yield* db.select().from(signupNotice).where(eq(signupNotice.personId, player.personId))).toHaveLength(1);
            yield* accounts.syncMember(first.communityId, { id: 840_001n, firstName: 'Player' }, MembershipStatusEnum.LEFT);
            yield* player.tapOn(before, call);
            expect(yield* db.select().from(signupPreference).where(eq(signupPreference.personId, player.personId))).toHaveLength(1);
            yield* erase.erase({ communityId: second.communityId, personId: player.personId });
            expect(yield* db.select().from(signupNotice).where(eq(signupNotice.personId, player.personId))).toHaveLength(0);
            expect(yield* db.select().from(signupPreference).where(eq(signupPreference.personId, player.personId))).toHaveLength(0);
            expect(player.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('offers helpers once at three hours and rechecks consent before one approved wave', () =>
        recordTelegram(function* ({ recorder }) {
            const seats = yield* SeatService;
            const { admin, sessionId, communityId, vote } = yield* listGame(recorder, 8413, 2);
            yield* vote(1, 'First');
            const one = yield* signupPlayer(recorder, communityId, 841_302);
            const two = yield* signupPlayer(recorder, communityId, 841_303);
            const three = yield* signupPlayer(recorder, communityId, 841_304);
            const four = yield* signupPlayer(recorder, communityId, 841_305);
            const departed = yield* signupPlayer(recorder, communityId, 841_306);
            const out = yield* signupPlayer(recorder, communityId, 841_307);
            for (const player of [one, two, three, four, departed, out]) {
                yield* player.tap(call);
            }
            yield* vote(7, 'Declined', { optionIds: [1] });
            yield* (yield* TelegramAccountService).syncMember(communityId, { id: 841_306n, firstName: 'Gone' }, MembershipStatusEnum.LEFT);
            yield* tick(due - 1);
            expect(admin.labels().flat().join(', ')).not.toContain('Покликати');
            yield* tick(due);
            const prompt = admin.screen();
            expect(prompt.text).toContain('зголосився виручити: 4.');
            expect(admin.labels()).toEqual([['✅ Покликати помічників']]);
            yield* tick(due);
            expect(admin.seen().filter(item => item.text.includes('Можу написати'))).toHaveLength(1);
            yield* admin.type('/games');
            expect(admin.labels().flat()).toContain('✅ Покликати помічників');
            expect(one.seen()).toHaveLength(1);
            yield* four.tap(call);
            yield* admin.tapOn(prompt, 'Покликати');
            yield* admin.tapOn(prompt, 'Покликати');
            expect(admin.screen().text).toContain('Покликав трьох.');
            expect(admin.screen().text).toContain('North Arena');
            expect(one.seen()).toHaveLength(2);
            expect(four.seen()).toHaveLength(1);
            expect(out.seen()).toHaveLength(1);
            expect(departed.seen()).toHaveLength(1);
            expect(one.labels()).toEqual([['✅ Граю', 'Цього разу ні']]);
            const invitation = one.screen();
            yield* three.tap('Цього разу ні');
            expect(three.screen().text).toContain('цього разу пропускаєш');
            yield* one.tap('✅ Граю');
            yield* one.tapOn(invitation, '✅ Граю');
            yield* two.tap('✅ Граю');
            expect(one.screen().text).toContain('❌ Не граю');
            expect(two.screen().text).toContain('Місця вже зайняли');
            expect((yield* seats.players(sessionId)).waiting).toHaveLength(0);
            expect(yield* seats.taken(sessionId)).toBe(2);
            expect(one.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('sends a new pause message after three unanswered invitations and ignores refusals cancellations and answered games', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const delivery = yield* SignupDeliveryService;
            const seed = yield* seasonFixture.seedSeason('three-silent', { adminId: 8414, groupChatId: -8414 });
            const admin = conversation(recorder, 8414);
            const player = yield* signupPlayer(recorder, seed.communityId, 841_401);
            yield* player.tap(call);
            for (const week of [1, 2, 3, 4, 5, 6, 7]) {
                const sessionId = yield* nextPoll(seed, 8414, week);
                const offset = week * 7 * 86_400_000;
                yield* testClock.setNow(due + offset);
                yield* delivery.tick(new Date(due + offset));
                if (week === 3) {
                    recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden'));
                }
                yield* admin.tap('Покликати');
                recorder.failures.delete('sendMessage');
                if (week === 3) {
                    expect(admin.screen().text).toContain('Не вдалося нікого покликати.');
                }
                if (week === 2) {
                    yield* player.tap('Цього разу ні');
                }
                if (week === 4) {
                    yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, sessionId));
                }
                const prior = player.screen().id;
                if (week !== 4) {
                    yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
                }
                yield* delivery.tick(new Date(kickoff + offset));
                expect(player.screen().id !== prior).toBe(week === 7);
                expect(player.screen().text.includes('Запрошення вимкнено')).toBe(week === 7);
            }
            yield* player.tap('Клич знову');
            expect(player.screen().text).toBe('✅ Знову кликатиму тебе.');
            expect(player.labels()).toEqual([]);
        })
    );

    it.effect('enters a regular on the approved usual poll and counts the real vote instead', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, communityId } = yield* offerSeason(recorder, 8415);
            const player = yield* signupPlayer(recorder, communityId, 841_501);
            yield* player.tap(friday);
            yield* tick(testClock.thursdayMorning);
            expect(player.seen()).toHaveLength(1);
            const offer = admin.screen();
            yield* admin.tap('✅ Надіслати');
            yield* admin.tapOn(offer, '✅ Надіслати');
            expect(player.seen()).toHaveLength(2);
            const note = player.screen();
            expect(note.text).toContain('Ти в складі');
            const group = gameGroup(recorder, -8415);
            expect(group.post().text).toContain('1 без голосування');
            yield* testClock.advanceNow(3000);
            yield* deliver({
                poll_answer: {
                    poll_id: recorded.lastPollId(recorder, -8415),
                    user: player.user,
                    option_ids: [0],
                    option_persistent_ids: []
                }
            });
            yield* player.tapOn(note, 'Пропустити');
            expect(group.post().text).not.toContain('без голосування');
            expect(group.post().text).toContain('1 з 22');
            expect(player.screen().text).toContain('в опитуванні є твій голос «✅ Граю»');
        })
    );

    it.effect('counts a poll no and a private skip once per game then pauses only Friday', () =>
        recordTelegram(function* ({ recorder }) {
            const delivery = yield* SignupDeliveryService;
            const seats = yield* SeatService;
            const game = yield* weeklyGame(recorder, 8416);
            const { player, vote, sessionId } = game;
            const note = player.screen();
            yield* player.type('/start');
            yield* player.tap('щопонеділка');
            yield* vote(1);
            yield* vote(1);
            yield* player.tapOn(note, 'Пропустити');
            expect(player.screen().text).toContain('Тебе вже немає в складі.');
            expect(yield* seats.taken(sessionId)).toBe(0);
            const next = yield* nextPoll(game, 8416, 1);
            yield* delivery.enroll(next);
            yield* delivery.enroll(next);
            const second = player.screen();
            yield* player.tap('Пропустити');
            yield* player.tapOn(second, 'Пропустити');
            expect(yield* seats.taken(next)).toBe(0);
            const db = yield* DbService;
            expect(player.screen().text).not.toContain('Два пропуски поспіль');
            yield* db
                .update(session)
                .set({ status: SessionStatusEnum.PLAYED })
                .where(inArray(session.id, [sessionId, next]));
            yield* delivery.tick(new Date(kickoff + 7 * 86_400_000));
            expect(player.screen().text).toContain('Два пропуски поспіль');
            yield* player.tap(friday);
            expect(player.screen().text).toBe('✅ Знову записую тебе щоп’ятниці.');
            yield* player.type('/start');
            expect(player.labels().flat()).toContain('✅ Граю щопонеділка');
            expect(player.labels().flat()).toContain('✅ Граю щоп’ятниці');
        })
    );

    it.effect('releases an undeliverable automatic seat and does not retry the same game', () =>
        recordTelegram(function* ({ recorder }) {
            const seats = yield* SeatService;
            const delivery = yield* SignupDeliveryService;
            const db = yield* DbService;
            const game = yield* weeklyGame(recorder, 8417);
            const next = yield* nextPoll(game, 8417, 1);
            recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden'));
            yield* delivery.enroll(next);
            recorder.failures.delete('sendMessage');
            yield* delivery.enroll(next);
            expect(yield* seats.taken(next)).toBe(0);
            expect(
                yield* db
                    .select()
                    .from(signupNotice)
                    .where(and(eq(signupNotice.sessionId, next), eq(signupNotice.kind, SignupNoticeKindEnum.WEEKLY)))
            ).toMatchObject([{ messageId: null, refused: true }]);
            expect(game.player.seen()).toHaveLength(2);
        })
    );

    it.effect('checks the displayed helper limit and rejects an old prompt after the last seat fills', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, communityId, vote } = yield* listGame(recorder, 8419, 2);
            const player = yield* signupPlayer(recorder, communityId, 841_901);
            yield* player.tap(call);
            yield* tick(due);
            expect(admin.labels()).toEqual([['✅ Покликати помічників']]);
            const old = admin.screen();
            yield* vote(2, 'First');
            yield* vote(3, 'Second');
            yield* admin.tapOn(old, 'Покликати');
            expect(admin.screen().text).toContain('Гравців уже вистачає. Нікого не кликав.');
            expect(player.seen()).toHaveLength(1);
        })
    );

    it.effect('skips a repost even for a newly enabled player and keeps earlier voters above regulars', () =>
        recordTelegram(function* ({ recorder }) {
            const seats = yield* SeatService;
            const db = yield* DbService;
            const delivery = yield* SignupDeliveryService;
            const game = yield* weeklyGame(recorder, 8420);
            const next = yield* nextPoll(game, 8420, 1);
            yield* deliver({
                poll_answer: {
                    poll_id: next,
                    user: { id: 842_014, first_name: 'Early', is_bot: false },
                    option_ids: [0],
                    option_persistent_ids: []
                }
            });
            yield* delivery.enroll(next);
            expect((yield* seats.players(next)).signed.map(row => row.displayName)).toEqual(['Early', game.player.user.first_name]);
            const extra = yield* signupPlayer(recorder, game.communityId, 842_015);
            yield* extra.tap(friday);
            yield* db
                .update(telegramPoll)
                .set({ closedAt: new Date(kickoff) })
                .where(eq(telegramPoll.sessionId, next));
            yield* db.insert(telegramPoll).values({
                sessionId: next,
                pollId: `repost-${next}`,
                chatId: -8420n,
                messageId: 120,
                options: [PollChoiceEnum.IN, PollChoiceEnum.OUT]
            });
            yield* delivery.enroll(next);
            expect(extra.seen()).toHaveLength(1);
            expect(yield* seats.taken(next)).toBe(2);
        })
    );

    it.effect('pauses the right weekday after the organizer marks a regular absent', () =>
        recordTelegram(function* ({ recorder }) {
            const { player, admin, sessionId } = yield* weeklyGame(recorder, 8421);
            for (const id of [842_101, 842_102, 842_103]) {
                yield* testClock.advanceNow(3000);
                yield* deliver({
                    poll_answer: {
                        poll_id: recorded.lastPollId(recorder, -8421),
                        user: { id, first_name: `Early ${id}`, is_bot: false },
                        option_ids: [0],
                        option_persistent_ids: []
                    }
                });
            }
            yield* testClock.setNow(testClock.kickOff);
            yield* admin.type('/games');
            yield* admin.tap('👕 Склади');
            yield* admin.tap('Змінити склади');
            yield* admin.tap('Player');
            yield* admin.tap('🚫 Не прийшов');
            expect(player.screen().text).not.toContain('Минулої гри тебе не було');
            const db = yield* DbService;
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
            yield* (yield* SignupDeliveryService).tick(new Date(testClock.kickOff));
            expect(player.screen().text).toContain('Минулої гри тебе не було');
            expect(player.labels()).toEqual([['🔁 Граю щоп’ятниці']]);
        })
    );

    it.effect('keeps the game card and gives a waiting helper the real state after voting', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, communityId, vote, group } = yield* listGame(recorder, 8422, 1);
            const first = yield* signupPlayer(recorder, communityId, 842_201);
            const second = yield* signupPlayer(recorder, communityId, 842_202);
            yield* first.tap(call);
            yield* second.tap(call);
            yield* testClock.setNow(due);
            yield* admin.type('/games');
            const card = admin.screen();
            yield* admin.tap('Покликати');
            expect(admin.screen().id).toBe(card.id);
            expect(admin.screen().text.startsWith('✅ Покликав двох.')).toBe(true);
            expect(admin.labels().flat()).toContain('👥 Ліміт');
            expect(admin.labels().flat().join(' ')).not.toContain('Покликати');
            yield* testClock.advanceNow(3000);
            yield* (yield* TelegramAccountService).chooseLanguage(842_201n, LocaleEnum.EN);
            yield* first.tap('✅ Граю');
            expect(first.screen().text).toContain('Choose “❌ Не граю”');
            expect(group.post().text).toContain('1 без голосування');
            yield* vote(2, 'Second');
            yield* second.tap('Цього разу ні');
            expect(second.screen().text).toContain('Ти в черзі.');
        })
    );

    it.effect('opens personal settings from both organizer screens without replacing language', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('personal-admin', { adminId: 8423, groupChatId: -8423 });
            const admin = yield* signupPlayer(recorder, communityId, 8423);
            expect(admin.labels().at(-1)).toEqual(['👤 Для мене', '🌐 Мова']);
            yield* admin.tap('Для мене');
            expect(admin.screen().text).not.toContain('Привіт');
            yield* admin.tap('✅ Згадувати мої ігри');
            expect(admin.labels().flat()).toContain('⬜ Згадувати мої ігри');
            expect(recorder.calls.findLast(item => item.method === 'answerCallbackQuery')?.payload.text).toContain('У всіх групах');
            yield* admin.tap(friday);
            expect(admin.labels().flat()).toContain(`✅ ${friday}`);
            expect(recorder.calls.findLast(item => item.method === 'answerCallbackQuery')?.payload.text).toContain('Два пропуски');
            yield* admin.tap('🏠 Меню');
            expect(admin.labels().at(-1)).toEqual(['👤 Для мене', '🌐 Мова']);
            yield* (yield* DbService).update(activity).set({ sport: SportEnum.BASKETBALL }).where(eq(activity.communityId, communityId));
            yield* admin.type('/start');
            expect(admin.labels().at(-1)).toEqual(['🌐 Мова']);
        })
    );

    it.effect('skips the organizer prompt without eligible helpers and rotates the seventh into the next wave', () =>
        recordTelegram(function* ({ recorder }) {
            const seed = yield* seasonFixture.seedSeason('rotation', { adminId: 8424, groupChatId: -8424 });
            const admin = conversation(recorder, 8424);
            const delivery = yield* SignupDeliveryService;
            yield* nextPoll(seed, 8424, 1);
            const week = 7 * 86_400_000;
            yield* testClock.setNow(due + week);
            const member = yield* signupPlayer(recorder, seed.communityId, 8424);
            yield* member.tap('Для мене');
            yield* member.tap(call);
            yield* delivery.tick(new Date(due + week));
            expect(admin.seen().filter(item => item.text.includes('Можу написати'))).toHaveLength(0);
            const players = [];
            for (let i = 1; i <= 7; i += 1) {
                const player = yield* signupPlayer(recorder, seed.communityId, 842_400 + i);
                yield* player.tap(call);
                players.push(player);
            }
            yield* delivery.tick(new Date(due + week));
            yield* admin.tap('Покликати');
            expect(players.filter(player => player.seen().length === 2)).toHaveLength(6);
            const seventh = players.find(player => player.seen().length === 1);
            yield* nextPoll(seed, 8424, 2);
            yield* testClock.setNow(due + 2 * week);
            yield* delivery.tick(new Date(due + 2 * week));
            yield* admin.tap('Покликати');
            expect(seventh?.seen()).toHaveLength(2);
        })
    );

    it.effect('mentions next Friday only while the switch remains on', () =>
        recordTelegram(function* ({ recorder }) {
            const game = yield* weeklyGame(recorder, 8425);
            yield* game.player.tap('Пропустити');
            expect(game.player.screen().text).toContain('Наступної п’ятниці запишу тебе знову.');
            const next = yield* nextPoll(game, 8425, 1);
            yield* (yield* SignupDeliveryService).enroll(next);
            const note = game.player.screen();
            yield* game.player.type('/start');
            yield* game.player.tap(friday);
            yield* game.player.tapOn(note, 'Пропустити');
            expect(game.player.screen().text).not.toContain('Наступної');
        })
    );

    it.effect('honors an earlier ballot and the queue and pauses a confirmed no-show', () =>
        recordTelegram(function* ({ recorder }) {
            const seats = yield* SeatService;
            const signup = yield* SignupService;
            const delivery = yield* SignupDeliveryService;
            const db = yield* DbService;
            const game = yield* weeklyGame(recorder, 8418);
            const next = yield* nextPoll(game, 8418, 1);
            yield* db.update(session).set({ capacityMin: 1, capacityMax: 1 }).where(eq(session.id, next));
            for (const id of [841_811, 841_812]) {
                yield* deliver({
                    poll_answer: {
                        poll_id: next,
                        user: { id, first_name: 'Early', is_bot: false },
                        option_ids: [0],
                        option_persistent_ids: []
                    }
                });
            }
            yield* delivery.enroll(next);
            expect(game.player.screen().text).toContain('Щоб стати в чергу');
            expect((yield* seats.roster(next)).map(row => row.status)).toEqual([SignupStatusEnum.IN, SignupStatusEnum.WAITLISTED]);
            yield* signup.toggleNoShow(
                { sessionId: game.sessionId, communityId: game.communityId, actorPersonId: null },
                game.player.personId
            );
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, game.sessionId));
            yield* delivery.tick(new Date(kickoff));
            expect(game.player.screen().text).toContain('Минулої гри тебе не було');
            expect(game.player.labels()).toEqual([['🔁 Граю щоп’ятниці']]);
        })
    );
});
