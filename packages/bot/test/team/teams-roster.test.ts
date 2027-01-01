import { layer, expect } from '@effect/vitest';
import { type SessionIdType, type PersonIdType, MembershipStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { TelegramAccountService } from '@rondo/core';
import { DbService, signup, rating, attendance, person, AttendanceOutcomeEnum, RatingModelEnum } from '@rondo/db';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import { eq, and } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { teamsCallback } from '../../src/@generic/util/teams-callback.util.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { buttonData } from '../@generic/util/button-data.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { draftTeams } from '../@generic/util/draft-teams.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { playerData } from '../@generic/util/player-data.util.ts';
import { teamLabels } from '../@generic/util/team-labels.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

const seats = Effect.fn('test.seats')(function* (sessionId: SessionIdType) {
    const db = yield* DbService;

    return yield* db.select({ status: signup.status, isGuest: signup.isGuest }).from(signup).where(eq(signup.sessionId, sessionId));
});

const statusOf = Effect.fn('test.statusOf')(function* (sessionId: SessionIdType, personId: PersonIdType) {
    const db = yield* DbService;
    const rows = yield* db
        .select({ status: signup.status })
        .from(signup)
        .where(and(eq(signup.sessionId, sessionId), eq(signup.personId, personId)));

    return rows[0]?.status ?? null;
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('guests and the roster in the team editor', it => {
    it.effect('adds guests of a host in three taps, by «Name +2» and by a typed name, all counted in the limit', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('teams-guests', { groupChatId: -3101, adminId: 311, players: 12 });
            const admin = conversation(recorder, adminNumbered(311));
            yield* openEditor(admin);
            const host = (yield* draftTeams(sessionId)).teams[0]?.[0] ?? '';
            yield* admin.press(playerData(admin.screen(), host));
            yield* admin.press(buttonData(admin.screen(), `➕ Гість від ${host}`));
            const counts = admin.screen();
            yield* admin.press(buttonData(counts, '+2'));
            const placed = yield* draftTeams(sessionId);
            yield* admin.type('Bohdan +1');
            const typed = yield* draftTeams(sessionId);
            yield* admin.press(buttonData(admin.screen(), '➕ Хтось прийшов'));
            yield* admin.press(buttonData(admin.screen(), '✍️ Інший — напиши імʼя'));
            const prompt = admin.screen();
            yield* admin.type('Friend Mark');
            const named = yield* draftTeams(sessionId);
            const guests = (yield* seats(sessionId)).filter(seat => seat.isGuest);

            expect(counts.text).toContain(`➕ Скільки гостей у ${host}?`);
            expect(teamLabels(counts)[0]).toEqual(['+1', '+2', '+3']);
            expect(placed.teams[0]?.filter(name => name.startsWith(`${host} +`))).toHaveLength(2);
            expect(typed.teams.flat().filter(name => name.startsWith('Bohdan +'))).toHaveLength(1);
            expect(prompt.text).toContain('✍️ Напиши імʼя гравця, який прийшов.');
            expect(named.teams.flat()).toContain('Friend Mark');
            expect(named.row.state.joined).toEqual([]);
            expect(guests.map(seat => seat.status)).toEqual(['in', 'in', 'in', 'in']);
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('stops waiting for a guest name when the admin changes language', () =>
        recordTelegram(function* ({ recorder }) {
            for (const id of [3876, 3877]) {
                const { sessionId } = yield* teamsGame(`teams-guest-language-${id}`, { groupChatId: -id, adminId: id, players: 8 });
                const admin = conversation(recorder, id);
                yield* admin.type('/start');
                const start = admin.screen();
                yield* openEditor(admin);
                yield* admin.tap('➕ Хтось прийшов');
                yield* admin.tap('✍️ Інший');
                if (id === 3876) {
                    yield* admin.type('/language');
                    yield* admin.tap('English');
                } else {
                    yield* admin.tapOn(start, '🌐 Мова');
                }
                yield* admin.type('Who is playing?');
                expect((yield* seats(sessionId)).filter(seat => seat.isGuest)).toEqual([]);
                expect((yield* draftTeams(sessionId)).teams.flat()).toHaveLength(8);
            }
        })
    );

    it.effect('reopens the editor only for the message whose guests were saved before a refused reply', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('teams-retry-input', { groupChatId: -3874, adminId: 3874, players: 12 });
            const admin = conversation(recorder, 3874);
            yield* openEditor(admin);
            const editor = admin.screen();
            const input = admin.type('Bohdan +2');
            recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden', { error_code: 403 }));
            const failed = yield* Effect.exit(input);
            recorder.failures.delete('sendMessage');
            expect(failed._tag).toBe('Failure');
            expect((yield* seats(sessionId)).filter(seat => seat.isGuest)).toHaveLength(2);

            const before = recorder.calls.length;
            yield* admin.type('Bohdan +2');
            expect(recorder.calls.slice(before).some(call => call.method === 'sendChatAction')).toBe(true);
            yield* admin.tapOn(editor, 'Bohdan');
            const retry = recorder.calls.length;
            yield* input;

            expect(recorder.calls.slice(retry).map(call => call.method)).toEqual(['sendMessage']);
            expect(admin.labels().flat()).toContain('Bohdan +2');
            expect(admin.labels().flat()).toContain('🔀 Перемішати');
            expect((yield* seats(sessionId)).filter(seat => seat.isGuest)).toHaveLength(2);
        })
    );

    it.effect('reopens the original game after a named guest was saved and the admin opened another editor', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, communityId } = yield* teamsGame('teams-guest-switch', { groupChatId: -3875, adminId: 3875, players: 8 });
            const other = requiredId((yield* seasonFixture.gamesOn(communityId, '2026-11-20'))[0]?.id);
            const admin = conversation(recorder, 3875);
            yield* openEditor(admin);
            yield* admin.tap('➕ Хтось прийшов');
            yield* admin.tap('✍️ Інший');
            const input = admin.type('Max');
            recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden', { error_code: 403 }));
            const failed = yield* Effect.exit(input);
            recorder.failures.delete('sendMessage');
            expect(failed._tag).toBe('Failure');
            expect((yield* seats(sessionId)).filter(seat => seat.isGuest)).toHaveLength(1);

            yield* admin.press(teamsCallback.build({ sessionId: other, version: 0, page: 0 }, 'e'));
            expect(teamsCallback.parse(buttonData(admin.screen(), '🔀 Перемішати'))?.sessionId).toBe(other);
            yield* input;

            expect(teamsCallback.parse(buttonData(admin.screen(), 'Max'))?.sessionId).toBe(sessionId);
            expect((yield* seats(sessionId)).filter(seat => seat.isGuest)).toHaveLength(1);
            expect((yield* seats(other)).filter(seat => seat.isGuest)).toEqual([]);
        })
    );

    it.effect('asks about guests when a host leaves or moves, gives the seat to the first waiting and places a late joiner', () =>
        recordTelegram(function* ({ recorder }) {
            const telegramAccountService = yield* TelegramAccountService;

            const db = yield* DbService;
            const { sessionId, communityId } = yield* teamsGame('teams-remove', { groupChatId: -3102, adminId: 312, players: 12 });
            const admin = conversation(recorder, adminNumbered(312));
            const waiting = yield* telegramAccountService.syncMember(
                communityId,
                { id: 31_299n, firstName: 'Waiting' },
                MembershipStatusEnum.ACTIVE
            );
            yield* openEditor(admin);
            const host = (yield* draftTeams(sessionId)).teams[1]?.[0] ?? '';
            yield* admin.type(`${host} +1`);
            yield* db.update(signup).set({ status: SignupStatusEnum.IN }).where(eq(signup.sessionId, sessionId));
            yield* db.insert(signup).values({ sessionId, personId: waiting, status: SignupStatusEnum.WAITLISTED });
            yield* admin.press(playerData(admin.screen(), host));
            yield* admin.press(buttonData(admin.screen(), '➡️ до Червоних'));
            const moveAsk = admin.screen();
            yield* admin.press(buttonData(moveAsk, '👥 Разом'));
            const movedTogether = yield* draftTeams(sessionId);
            yield* admin.press(playerData(admin.screen(), host));
            yield* admin.press(buttonData(admin.screen(), '🚫 Не грає'));
            const removeAsk = admin.screen();
            yield* admin.press(buttonData(removeAsk, '🗑 Разом з гостями'));
            const removed = yield* draftTeams(sessionId);
            yield* admin.press(buttonData(admin.screen(), '➕ Хтось прийшов'));
            const joiners = admin.screen();
            yield* admin.press(buttonData(joiners, host));
            const joined = yield* draftTeams(sessionId);

            expect(moveAsk.text).toContain('з гостями (1). Перенести їх теж?');
            expect(movedTogether.teams[0]).toEqual(expect.arrayContaining([host, `${host} +1`]));
            expect(removeAsk.text).toContain('⏳ Місце займе Waiting.');
            expect(removed.teams.flat()).not.toContain(host);
            expect(removed.teams.flat()).toContain('Waiting');
            expect(joiners.text).toContain('Хто прийшов?');
            expect(joined.teams.flat()).toContain(host);
            expect(joined.pending).toEqual([]);
        })
    );

    it.effect('records a no-show on the field and rebalances, and sets tiers by tapping, never shown in the post', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* teamsGame('teams-field', { groupChatId: -3103, adminId: 313, players: 13 });
            const admin = conversation(recorder, adminNumbered(313, 'de'));
            yield* testClock.setNow(Date.parse('2026-11-27T18:05:00Z'));
            yield* openEditor(admin);
            const noLevels = admin.screen().text;
            const absent = (yield* draftTeams(sessionId)).teams[0]?.[0] ?? '';
            yield* admin.press(playerData(admin.screen(), absent));
            yield* admin.press(buttonData(admin.screen(), '🚫 Raus'));
            yield* admin.press(buttonData(admin.screen(), '🚫 Nicht erschienen'));
            const after = yield* draftTeams(sessionId);
            yield* admin.press(buttonData(admin.screen(), '⚙️ Stärke und Farben'));
            const tiers = admin.screen();
            const someone = requiredId(after.teams[1]?.[0]);
            yield* admin.press(buttonData(tiers, someone));
            yield* admin.press(buttonData(admin.screen(), someone));
            const cycled = admin.screen();
            const stored = yield* db
                .select({ mu: rating.mu })
                .from(rating)
                .where(and(eq(rating.model, RatingModelEnum.ORGANIZER_SEED)));
            yield* admin.press(buttonData(cycled, '⬅️ Zu den Teams'));
            const withLevels = admin.screen().text;

            expect(noLevels).not.toContain('keine Spielstärke');
            expect(after.teams.flat()).not.toContain(absent);
            expect(after.teams.map(members => members.length)).toEqual([6, 6]);
            expect(tiers.text).toContain('nur für dich sichtbar');
            expect(teamLabels(cycled).flat()).toContain(`💪 ${someone}`);
            expect(stored.map(row => row.mu)).toContain(8);
            expect(withLevels).toMatch(/⚖️ (Die Teams sind gleich stark|Die Teams sind fast gleich stark|Ein Team ist stärker)\./u);
        })
    );

    it.effect(
        'takes an edited list pasted in the usual format, asks once about an unknown name and offers buttons for an ambiguous one',
        () =>
            recordTelegram(function* ({ recorder }) {
                const telegramAccountService = yield* TelegramAccountService;

                const { sessionId, communityId } = yield* teamsGame('teams-paste', { groupChatId: -3104, adminId: 314, players: 8 });
                yield* telegramAccountService.syncMember(communityId, { id: 31_490n, firstName: 'Lev' }, MembershipStatusEnum.ACTIVE);
                const chosen = yield* telegramAccountService.syncMember(
                    communityId,
                    { id: 31_491n, firstName: 'Lev' },
                    MembershipStatusEnum.ACTIVE
                );
                const admin = conversation(recorder, adminNumbered(314));
                yield* openEditor(admin);
                yield* admin.type('🔵 Andriy, Bohdan +1, Vasyl, Hryhoriy, Nobody\n🔴 Dmytro, Yevhen, Zakhar, Ivan, Lev');
                const ambiguous = admin.screen();
                yield* admin.press(ambiguous.buttons[1]?.[0]?.callback_data ?? '');
                const unknown = admin.screen();
                yield* admin.press(buttonData(unknown, '⏭ Пропустити'));
                const pasted = yield* draftTeams(sessionId);

                expect(ambiguous.text).toBe('❓ «Lev» — хто саме?');
                expect(teamLabels(ambiguous)).toEqual([['Lev'], ['Lev'], ['⏭ Пропустити']]);
                expect(unknown.text).toBe('❓ Не знаю: Nobody. Додати як гостей?');
                expect(pasted.teams[0]).toEqual(['Andriy', 'Bohdan', 'Bohdan +1', 'Vasyl', 'Hryhoriy']);
                expect(pasted.teams[1]).toEqual(['Dmytro', 'Yevhen', 'Zakhar', 'Ivan', 'Lev']);
                expect(pasted.row.state.teams[1]).toContain(chosen);
                expect(pasted.pending).toEqual([]);
                expect(pasted.row.state.colours).toEqual(['blue', 'red']);
                expect(admin.screen().text).toContain('📋 Взяв склади з тексту.');
            })
    );

    it.effect('asks before a late joiner goes over the limit of a full game and otherwise puts him in the queue', () =>
        recordTelegram(function* ({ recorder }) {
            const telegramAccountService = yield* TelegramAccountService;

            const db = yield* DbService;
            const { communityId, sessionId } = yield* teamsGame('teams-seats-full', { groupChatId: -3601, adminId: 361, players: 22 });
            const waiting = yield* telegramAccountService.syncMember(
                communityId,
                { id: 936_101n, firstName: 'Queued' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(signup).values({ sessionId, personId: waiting, status: SignupStatusEnum.WAITLISTED });
            const late = yield* telegramAccountService.syncMember(
                communityId,
                { id: 936_102n, firstName: 'Latecomer' },
                MembershipStatusEnum.ACTIVE
            );
            const admin = conversation(recorder, adminNumbered(361));
            yield* testClock.setNow(Date.parse('2026-11-27T17:00:00Z'));
            yield* openEditor(admin);
            yield* admin.tap('➕ Хтось прийшов');
            yield* admin.tap('Latecomer');
            const asked = admin.screen();
            yield* admin.press(buttonData(asked, '⏳ Додати в чергу'));
            const queued = yield* statusOf(sessionId, late);
            yield* admin.tap('➕ Хтось прийшов');
            yield* admin.tap('Latecomer');
            yield* admin.press(buttonData(admin.screen(), '➕ Додати понад ліміт'));
            const over = yield* statusOf(sessionId, late);
            const { teams } = yield* draftTeams(sessionId);

            expect(asked.text).toContain('Гра повна: 22 з 22.');
            expect(asked.text).toContain('⏳ У черзі: 1. Queued');
            expect(queued).toBe('waitlisted');
            expect(over).toBe('in');
            expect(teams.flat()).toContain('Latecomer');
        })
    );

    it.effect('asks after the kick-off whether a player did not come or left, and lets a no-show who came after all join again', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* teamsGame('teams-seats-noshow', { groupChatId: -3602, adminId: 362, players: 12 });
            const admin = conversation(recorder, adminNumbered(362));
            yield* testClock.setNow(Date.parse('2026-11-27T18:10:00Z'));
            yield* openEditor(admin);
            const absent = (yield* draftTeams(sessionId)).teams[0]?.[0] ?? '';
            yield* admin.press(playerData(admin.screen(), absent));
            yield* admin.press(buttonData(admin.screen(), '🚫 Не грає'));
            const asked = teamLabels(admin.screen()).flat();
            yield* admin.press(buttonData(admin.screen(), '🚫 Не прийшов'));
            yield* admin.tap('➕ Хтось прийшов');
            yield* admin.tap(absent);
            const marks = yield* db
                .select()
                .from(attendance)
                .where(and(eq(attendance.sessionId, sessionId), eq(attendance.outcome, AttendanceOutcomeEnum.NO_SHOW)));

            expect(asked).toEqual(expect.arrayContaining(['🚫 Не прийшов на гру', '🗑 Відмовився заздалегідь']));
            expect((yield* draftTeams(sessionId)).teams.flat()).toContain(absent);
            expect(marks).toEqual([]);
        })
    );

    it.effect('puts a pasted player of a full game in the queue and says so instead of seating him', () =>
        recordTelegram(function* ({ recorder }) {
            const telegramAccountService = yield* TelegramAccountService;

            const { communityId, sessionId } = yield* teamsGame('teams-seats-paste', { groupChatId: -3603, adminId: 363, players: 22 });
            const late = yield* telegramAccountService.syncMember(
                communityId,
                { id: 936_301n, firstName: 'Pasted' },
                MembershipStatusEnum.ACTIVE
            );
            const admin = conversation(recorder, adminNumbered(363));
            yield* openEditor(admin);
            yield* admin.type('🔴 Bohdan, Vasyl, Hryhoriy, Pasted\n🔵 Dmytro, Yevhen, Zakhar, Ivan');

            expect(admin.screen().text).toContain('⏳ Гра повна — у черзі: Pasted. Понад ліміт: ➕ Хтось прийшов.');
            expect(yield* statusOf(sessionId, late)).toBe('waitlisted');
            expect((yield* draftTeams(sessionId)).teams.flat()).not.toContain('Pasted');
        })
    );

    it.effect('tells the guests of a host with a long name apart on their buttons', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { people } = yield* teamsGame('teams-guest-labels', { groupChatId: -3112, adminId: 316, players: 10 });
            yield* db
                .update(person)
                .set({ displayName: 'Lev Polishchuk' })
                .where(eq(person.id, requiredId(people[9])));
            const admin = conversation(recorder, adminNumbered(316));
            yield* openEditor(admin);
            yield* admin.tap('Lev P.');
            yield* admin.tap('➕ Гість від Lev P.');
            yield* admin.tap('+2');
            const guests = teamLabels(admin.screen())
                .flat()
                .filter(label => label.includes(' +'));

            expect(guests).toHaveLength(2);
            expect(new Set(guests).size).toBe(2);
        })
    );

    it.effect(
        'looks a typed name up like a paste: one match joins, several ask, a player already in is not added again, none is a guest',
        () =>
            recordTelegram(function* ({ recorder }) {
                const telegramAccountService = yield* TelegramAccountService;

                const { sessionId, communityId } = yield* teamsGame('teams-typed-name', { groupChatId: -3604, adminId: 364, players: 8 });
                const known = yield* telegramAccountService.syncMember(
                    communityId,
                    { id: 3_640_001n, firstName: 'Volodymyr', lastName: 'Kostenko' },
                    MembershipStatusEnum.ACTIVE
                );
                yield* telegramAccountService.syncMember(communityId, { id: 3_640_002n, firstName: 'Oleh' }, MembershipStatusEnum.ACTIVE);
                yield* telegramAccountService.syncMember(communityId, { id: 3_640_003n, firstName: 'Oleh' }, MembershipStatusEnum.ACTIVE);
                const admin = conversation(recorder, adminNumbered(364));
                const typeName = (name: string) =>
                    Effect.gen(function* () {
                        yield* openEditor(admin);
                        yield* admin.press(buttonData(admin.screen(), '➕ Хтось прийшов'));
                        yield* admin.press(buttonData(admin.screen(), '✍️ Інший'));
                        yield* admin.type(name);

                        return admin.screen();
                    });
                yield* typeName('Volodymyr Kostenko');
                const afterKnown = yield* seats(sessionId);
                const { teams } = yield* draftTeams(sessionId);
                const several = yield* typeName('Oleh');
                const again = yield* typeName('Volodymyr Kostenko');
                const afterAgain = yield* seats(sessionId);
                yield* typeName('Stranger');
                const afterStranger = yield* seats(sessionId);

                expect(yield* statusOf(sessionId, known)).toBe('in');
                expect(afterKnown.filter(seat => seat.isGuest)).toEqual([]);
                expect(teams.flat()).toContain('Volodymyr Kostenko');
                expect(
                    teamLabels(several)
                        .flat()
                        .filter(label => label === 'Oleh')
                ).toHaveLength(2);
                expect(afterAgain).toHaveLength(afterKnown.length);
                expect(again.text).toContain('«Volodymyr Kostenko» вже в грі.');
                expect(afterStranger.filter(seat => seat.isGuest)).toHaveLength(1);
            })
    );
});
