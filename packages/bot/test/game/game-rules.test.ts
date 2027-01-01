import { layer, expect } from '@effect/vitest';
import { DraftSchema, DrawRuleEnum, SessionStatusEnum, WinRuleEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { GameRecordService, GameRulesService, ScheduleService, SessionService, usualTeamCount } from '@rondo/core';
import { DbService, gameRules, session, team } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { emptyDraft } from '../../src/game/constant/empty-draft.constant.ts';
import { runTeamsTick } from '../../src/update/task/run-teams-tick.task.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { gameGroup } from '../@generic/util/game-group.util.ts';
import { listGame } from '../@generic/util/list-game.util.ts';
import { matchNight } from '../@generic/util/match-night.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('game rules', it => {
    it.effect('changes each rule in three taps before the poll and on the card and keeps the duration after a move', () =>
        recordTelegram(function* ({ recorder }) {
            const records = yield* GameRecordService;
            const { communityId } = yield* seasonFixture.seedSeason('rules-card', { groupChatId: -7801, adminId: 7801 });
            const admin = conversation(recorder, 7801);
            expect((yield* Schema.decodeEffect(Schema.fromJsonString(DraftSchema.cases.new))(JSON.stringify(emptyDraft))).view).toBe(
                'main'
            );
            yield* admin.type('/newgame');
            expect(admin.screen().text).toContain('19:00–20:30');
            yield* admin.tap('⚙️ 90 хв');
            yield* admin.tap('Вся гра');
            yield* admin.tap('120 хв');
            expect(admin.screen().text).toContain('✓ 🕒 Вся гра: 120 хв');
            yield* admin.tap('⚙️');
            yield* admin.tap('Один матч:');
            yield* admin.tap('10 хв');
            yield* admin.tap('⚙️');
            yield* admin.tap('⚽ Голи:');
            yield* admin.tap('⚽ до 3 голів');
            yield* admin.tap('⚙️');
            yield* admin.tap('Нічия:');
            yield* admin.tap('Пенальті');
            yield* admin.tap('⚙️');
            yield* admin.tap('🏆');
            yield* admin.tap('Кожен з кожним');
            yield* admin.tap('⚙️');
            expect(admin.labels().flat().join(' ')).not.toContain('Нічия:');
            yield* admin.tap('Назад');
            expect(admin.labels().flat()).toContain('⚙️ 120 хв · матч 10′ · до 3 голів');
            yield* admin.tap('✅ Надіслати');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            const id = requiredId(game?.id);
            expect((yield* records.load(id)).rules).toMatchObject({
                minutes: 10,
                goalLimit: 3,
                drawRule: 'penalties',
                winRule: 'round_robin'
            });
            const group = gameGroup(recorder, -7801);
            expect(group.post().text).toContain('19:00–21:00');
            expect(recorder.calls.find(call => call.method === 'sendPoll')?.payload.question).not.toContain('21:00');
            yield* admin.tap('⚙️ 120 хв');
            yield* admin.tap('Один матч:');
            yield* admin.tap('12 хв');
            expect((yield* records.load(id)).rules.minutes).toBe(12);
            yield* admin.tap('⚙️');
            yield* admin.tap('Вся гра');
            yield* admin.type('601');
            expect(admin.screen().text).toContain('20');
            yield* admin.type('125');
            expect(admin.screen().text).toContain('✓ 🕒 Вся гра: 125 хв');
            yield* admin.tap('⚙️ 125 хв');
            yield* admin.tap('Вся гра');
            expect(admin.labels().flat()).toContain('✓ 125 хв');
            yield* admin.tap('Назад');
            yield* admin.tap('Назад');
            yield* testClock.advanceNow(3000);
            yield* admin.tap('🕖 Час');
            yield* admin.type('20:15');
            yield* admin.tap('Змінити без повідомлення');
            expect(group.post().text).toContain('20:15–22:20');
            expect(admin.screen().text).toContain('Список оновлено, в опитуванні старі дані.');
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('toggles booked pitches and restores sizes while keeping hand-set limits and typed minutes', () =>
        recordTelegram(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('rules-fields', { groupChatId: -7802, adminId: 7802 });
            const admin = conversation(recorder, 7802);
            yield* admin.type('/newgame');
            yield* admin.tap('2 поля');
            expect(admin.labels().flat()).toEqual(expect.arrayContaining(['Макс. 44', 'Мін. 20', '✓ 2 поля']));
            yield* admin.tap('1 поле');
            expect(admin.labels().flat()).toEqual(expect.arrayContaining(['Макс. 22', 'Мін. 10']));
            yield* admin.tap('+1');
            yield* admin.tap('2 поля');
            expect(admin.labels().flat()).toContain('Макс. 23');
            yield* admin.tap('⚙️ 90 хв');
            yield* admin.tap('Вся гра');
            yield* admin.type('19');
            expect(admin.screen().text).toContain('600');
            yield* admin.type('2.5');
            expect(admin.screen().text).toContain('600');
            yield* admin.type('600');
            expect(admin.screen().text).toContain('19:00–05:00');
            yield* admin.tap('✅ Надіслати');
            yield* admin.tap('1 поле');
            expect(admin.screen().text).toContain('23');
        })
    );

    it.effect('keeps chosen rules and fields but gets fresh automatic sizes for every suggestion and toggle', () =>
        recordTelegram(function* ({ recorder }) {
            const sessions = yield* SessionService;
            const { communityId, park } = yield* seasonFixture.seedSeason('rules-switch', { groupChatId: -7822, adminId: 7822 });
            const admin = conversation(recorder, 7822);
            const base = { communityId, timezone: 'Europe/Vienna', title: null, actorPersonId: null, venueId: park, localTime: '18:30' };
            yield* admin.type('/newgame');
            yield* admin.tap('2 поля');
            yield* admin.tap('⚙️ 90 хв');
            yield* admin.tap('Вся гра');
            yield* admin.tap('120 хв');
            yield* sessions.create({ ...base, localDate: '2026-11-24', fieldsPlanned: 2, capacityMax: 27, capacityMin: 17 });
            yield* admin.tap('↔️ ');
            expect(admin.labels().flat()).toEqual(expect.arrayContaining(['✓ 2 поля', 'Макс. 27', 'Мін. 17']));
            expect(admin.screen().text).toContain('18:30–20:30');
            yield* admin.tap('1 поле');
            expect(admin.labels().flat()).toContain('Макс. 18');
            yield* sessions.create({ ...base, localDate: '2026-11-25', fieldsPlanned: 2, capacityMax: 26, capacityMin: 16 });
            yield* admin.tap('2 поля');
            expect(admin.labels().flat()).toEqual(expect.arrayContaining(['Макс. 26', 'Мін. 16']));
            yield* admin.tap('+1');
            yield* admin.tap('↔️ ');
            expect(admin.labels().flat()).toEqual(expect.arrayContaining(['Макс. 27', 'Мін. 16']));
        })
    );

    it.effect('takes both sizes from the last two-pitch booking and still opens three-pitch cards', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId, north } = yield* seasonFixture.seedSeason('rules-venue', { groupChatId: -7807, adminId: 7807 });
            const sessions = yield* SessionService;
            const previous = yield* sessions.create({
                communityId,
                venueId: north,
                localDate: '2026-11-25',
                localTime: '19:00',
                timezone: 'Europe/Vienna',
                fieldsPlanned: 2,
                capacityMax: 28,
                capacityMin: 18,
                actorPersonId: null,
                title: null
            });
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, previous));
            const admin = conversation(recorder, 7807);
            yield* admin.type('/newgame');
            expect(admin.labels().flat()).toEqual(expect.arrayContaining(['Макс. 28', 'Мін. 18', '✓ 2 поля']));
            yield* admin.tap('1 поле');
            yield* admin.tap('2 поля');
            expect(admin.labels().flat()).toEqual(expect.arrayContaining(['Макс. 28', 'Мін. 18']));
            yield* admin.tap('✅ Надіслати');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            yield* db
                .update(session)
                .set({ fieldsPlanned: 3 })
                .where(eq(session.id, requiredId(game?.id)));
            yield* admin.type('/games');
            yield* admin.tap('Пт 27.11 19:00');
            expect(admin.labels().flat()).toContain('✓ 3 поля');
        })
    );

    it.effect('ranks nearby starts, venue and community in order and separates two-team rules', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const sessions = yield* SessionService;
            const rules = yield* GameRulesService;
            const { communityId, north, park } = yield* seasonFixture.seedSeason('rules-priority', { groupChatId: null, adminId: 7803 });
            const base = {
                communityId,
                timezone: 'Europe/Vienna',
                localTime: '19:00',
                venueId: north,
                capacityMax: 22,
                actorPersonId: null,
                title: null
            };
            for (const [index, venueId, localTime, minutes] of [
                [1, north, '18:00', 5],
                [2, north, '20:01', 6],
                [3, park, '19:00', 8],
                [4, north, '19:00', 12]
            ] as const) {
                const id = yield* sessions.create({
                    ...base,
                    venueId,
                    localTime,
                    localDate: `2026-12-0${index}`,
                    fieldsPlanned: 2,
                    settings: {
                        duration: minutes * 10,
                        minutes,
                        goalLimit: 3,
                        drawRule: DrawRuleEnum.PENALTIES,
                        winRule: WinRuleEnum.TWO_IN_A_ROW
                    }
                });
                if (index === 4) {
                    yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, id));
                }
            }
            const target = { ...base, localDate: '2026-12-07' };
            const near = yield* rules.defaults(target);
            expect(near).toMatchObject({
                duration: 50,
                minutes: 5,
                fields: 2,
                goalLimit: 3,
                winRule: 'two_in_a_row',
                drawRule: 'penalties'
            });
            const sameVenue = yield* rules.defaults({ ...target, localTime: '10:00' });
            expect(sameVenue).toMatchObject({ duration: 60, minutes: 6 });
            const community = yield* rules.defaults({ ...target, venueId: null });
            expect(community).toMatchObject({ duration: 80, minutes: 8 });
            const id = yield* sessions.create({ ...target, fieldsPlanned: near.fields, settings: near });
            const game = yield* sessions.require(communityId, id);
            const pair = yield* rules.rulesOf(game, 2);
            expect(pair).toMatchObject({ minutes: 50, goalLimit: null, fieldCount: 1 });
            const four = yield* rules.rulesOf(game, 4);
            expect(four).toMatchObject({ minutes: 5, goalLimit: 3, fieldCount: 2 });
            yield* rules.setRules({ game, teamCount: 2, patch: { minutes: 15, goalLimit: 5 }, actorPersonId: null });
            const three = yield* rules.rulesOf(game, 3);
            expect(three).toMatchObject({ minutes: 5, goalLimit: 3, fieldCount: 1 });
            const overrides = yield* rules.rulesOf(game, 2);
            expect(overrides).toMatchObject({ minutes: 15, goalLimit: 5 });
            const next = { ...target, localDate: '2026-12-08' };
            const settings = yield* rules.defaults(next);
            const later = yield* sessions.create({ ...next, fieldsPlanned: settings.fields, settings });
            const other = yield* sessions.require(communityId, later);
            const anotherPair = yield* rules.rulesOf(other, 2);
            expect(anotherPair).toMatchObject({ minutes: 15, goalLimit: 5 });
            const anotherThree = yield* rules.rulesOf(other, 3);
            expect(anotherThree).toMatchObject({ minutes: 5, goalLimit: 3 });
            yield* rules.setRules({ game, teamCount: 3, patch: { minutes: 7 }, actorPersonId: null });
            expect((yield* rules.rulesOf(other, 3)).minutes).toBe(5);
        })
    );

    it.effect('stores ordinary rules, ranks the two formats separately and keeps an explicit unlimited answer', () =>
        Effect.gen(function* () {
            const sessions = yield* SessionService;
            const rules = yield* GameRulesService;
            const db = yield* DbService;
            const { communityId, north: venueId } = yield* seasonFixture.seedSeason('rules-separated', {
                groupChatId: null,
                adminId: 7810
            });
            const base = {
                communityId,
                venueId,
                timezone: 'Europe/Vienna',
                localTime: '19:00',
                capacityMax: 15,
                title: null,
                actorPersonId: null
            };
            const id = yield* sessions.create({ ...base, localDate: '2026-12-01' });
            const game = yield* sessions.require(communityId, id);
            expect(game.fieldsPlanned).toBeNull();
            const rows = yield* db.select().from(gameRules).where(eq(gameRules.sessionId, id));
            expect(rows).toHaveLength(1);
            yield* rules.setRules({ game, teamCount: 2, patch: { goalLimit: 5 }, actorPersonId: null });
            const later = yield* sessions.create({ ...base, localDate: '2026-12-02' });
            const other = yield* sessions.require(communityId, later);
            yield* rules.setRules({
                game: other,
                teamCount: 2,
                patch: { goalLimit: null, winRule: WinRuleEnum.ROUND_ROBIN, drawRule: DrawRuleEnum.PENALTIES },
                actorPersonId: null
            });
            const kept = yield* rules.rulesOf(other, 3);
            expect(kept).toMatchObject({ winRule: 'round_robin', drawRule: 'penalties' });
            const next = yield* rules.defaults({ ...base, localDate: '2026-12-03' });
            expect(next).toMatchObject({ twoGoalLimit: null, winRule: 'winner_stays', drawRule: 'players_decide' });
        })
    );

    it.effect('changes venue after picking a rule and two pitches without using a future booking', () =>
        recordTelegram(function* ({ recorder }) {
            const sessions = yield* SessionService;
            const { communityId, park } = yield* seasonFixture.seedSeason('rules-move', { groupChatId: -7811, adminId: 7811 });
            const admin = conversation(recorder, 7811);
            yield* admin.type('/newgame');
            yield* sessions.create({
                communityId,
                venueId: park,
                timezone: 'Europe/Vienna',
                localTime: '19:00',
                localDate: '2026-12-20',
                fieldsPlanned: 2,
                capacityMax: 38,
                capacityMin: 22,
                title: null,
                actorPersonId: null
            });
            yield* admin.tap('2 поля');
            yield* admin.tap('⚙️ 90 хв');
            yield* admin.tap('Вся гра');
            yield* admin.tap('120 хв');
            yield* admin.tap('📍 North Arena');
            yield* admin.tap('Park Field');
            expect(admin.labels().flat()).toEqual(expect.arrayContaining(['Макс. 36', 'Мін. 20', '✓ 2 поля']));
            expect(admin.labels().flat().join(' ')).toContain('⚙️ 120 хв');
        })
    );

    it.effect('keeps a long game open during automatic completion until the booking ends', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const schedule = yield* ScheduleService;
            const { sessionId } = yield* matchNight('rules-complete', { adminId: 7812, groupChatId: -7812, teams: 2 });
            const end = new Date('2026-11-28T04:00:00Z');
            yield* db.update(session).set({ endsAt: end }).where(eq(session.id, sessionId));
            yield* schedule.finishPast(new Date('2026-11-28T01:00:00Z'));
            const [game] = yield* db.select().from(session).where(eq(session.id, sessionId));
            expect(game?.status).toBe('open');
            yield* schedule.finishPast(end);
            const [finished] = yield* db.select().from(session).where(eq(session.id, sessionId));
            expect(finished?.status).toBe('played');
        })
    );

    it.effect('offers both leaving only with two teams waiting and explains it before teams exist', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* matchNight('rules-five', { adminId: 7813, groupChatId: -7813, teams: 5 });
            yield* db.update(session).set({ fieldsPlanned: 2 }).where(eq(session.id, sessionId));
            const admin = conversation(recorder, 7813);
            yield* admin.type('/games');
            yield* admin.tap('Пт 27.11 19:00');
            expect(admin.labels().flat()).not.toContain('✓ 2 поля');
            yield* admin.tap('⚙️ Правила');
            yield* admin.tap('🏆');
            expect(admin.labels().flat()).toContain('Після 2 перемог поспіль — заміна');
            yield* admin.tap('Переможець лишається');
            yield* admin.tap('⚙️');
            yield* admin.tap('Нічия:');
            expect(admin.labels().flat()).not.toContain('👋 Ідуть обидві');
            yield* admin.tap('2️⃣ Іде, у кого 2 нічиї поспіль');
            expect(admin.screen().text).toContain('✓ 2️⃣ Іде, у кого 2 нічиї поспіль');
            yield* admin.tap('⚙️ Правила');
            yield* admin.tap('2️⃣ Іде, у кого 2 нічиї поспіль');
            expect(admin.labels().flat()).toContain('✓ 2️⃣ Іде, у кого 2 нічиї поспіль');
            yield* admin.tap('♾ Грають далі ті самі');
            expect(admin.screen().text).toContain('✓ ♾ Грають далі ті самі');
            yield* admin.type('/newgame');
            yield* admin.tap('⚙️ 90 хв');
            yield* admin.tap('Нічия:');
            expect(admin.labels().flat().join(' ')).toContain('Ідуть обидві (від');
        })
    );

    it.effect('offers the record once at the end of a long two-team game', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* matchNight('rules-end', { adminId: 7804, groupChatId: -7804, teams: 2 });
            const admin = conversation(recorder, 7804);
            const end = Date.parse('2026-11-28T00:30:00Z');
            yield* db
                .update(session)
                .set({ endsAt: new Date(end) })
                .where(eq(session.id, sessionId));
            yield* runTeamsTick(new Date('2026-11-27T23:00:00Z'));
            expect(admin.seen()).toHaveLength(0);
            yield* runTeamsTick(new Date('2026-11-28T09:00:00Z'));
            expect(admin.seen()).toHaveLength(1);
            yield* runTeamsTick(new Date('2026-11-28T10:00:00Z'));
            expect(admin.seen()).toHaveLength(1);
            yield* admin.tap('Назад');
            yield* admin.tap('⚙️');
            expect(admin.labels().flat().join(' ')).not.toMatch(/Нічия:|Перемога:/u);
        })
    );

    it.effect('promotes the queue on a second pitch and keeps every seat when going back to one', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { admin, group, vote, sessionId, communityId } = yield* listGame(recorder, 7806, 2);
            // An existing game whose two places came from its venue
            yield* db.update(session).set({ customCapacity: false }).where(eq(session.id, sessionId));
            const [last] = yield* seasonFixture.gamesOn(communityId, '2026-11-20');
            yield* db
                .update(session)
                .set({ capacityMax: 2, capacityMin: 2 })
                .where(eq(session.id, requiredId(last?.id)));
            yield* vote(1, 'A');
            yield* vote(2, 'B');
            yield* vote(3, 'C');
            expect(group.post().text).toContain('Черга: C');
            yield* testClock.advanceNow(3000);
            const before = admin.screen();
            yield* admin.tap('2 поля');
            expect(admin.screen().text).toContain('2 поля · 3 з 4 · мінімум 4\nБракуватиме 1.\nC зайде у склад.');
            expect(group.post().text).toContain('Черга: C');
            yield* admin.tap('Так, 2 поля');
            expect(admin.screen().text).toContain('✓ 2 поля · 4 місця · мінімум 4\nНаписав у «Games», що C у складі.');
            expect(admin.screen().text).toContain('ще 1 до мінімуму');
            yield* admin.tapOn(before, '2 поля');
            expect(group.post().text).toContain('3 з 4');
            expect(group.post().text).toContain('A, B, C');
            yield* testClock.advanceNow(3000);
            yield* admin.tap('1 поле');
            expect(group.post().text).toContain('3 з 2');
            expect(admin.screen().text).toContain('1 понад ліміт');
            expect(admin.screen().text).toContain('Список оновлено, в опитуванні старі дані.');
            expect(group.post().text).toContain('A, B, C');
            expect(group.posts()).toBe(1);
            const mentions = recorder.calls.filter(call => call.payload.chat_id === -7806 && String(call.payload.text).includes('🎉'));
            expect(mentions).toHaveLength(1);
            expect(mentions[0]?.payload.text).toContain('tg://user?id=780603');
        })
    );

    it.effect('explains the automatic rotation for four teams on two pitches', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* matchNight('rules-four', { adminId: 7808, groupChatId: -7808, teams: 4 });
            yield* db.update(session).set({ fieldsPlanned: 2 }).where(eq(session.id, sessionId));
            const admin = conversation(recorder, 7808);
            yield* admin.type('/games');
            yield* admin.tap('Пт 27.11 19:00');
            expect(admin.labels().flat()).not.toContain('✓ 2 поля');
            yield* admin.tap('⚙️ Правила');
            expect(admin.screen().text).toContain('кожен грає з кожним');
            expect(admin.labels().flat().join(' ')).not.toMatch(/Нічия:|Перемога:|🏟/u);
        })
    );

    it.effect('makes and posts six teams on two pitches without losing the rules picked before teams', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const records = yield* GameRecordService;
            const { sessionId } = yield* teamsGame('rules-six', { adminId: 7805, groupChatId: -7805, players: 30 });
            const admin = conversation(recorder, 7805);
            expect([20, 24, 30].map(players => usualTeamCount(players, 2))).toEqual([4, 4, 5]);
            yield* admin.type('/games');
            yield* admin.tap('Пт 27.11 19:00');
            yield* admin.tap('2 поля');
            yield* admin.tap('⚙️ 90 хв');
            yield* admin.tap('Один матч:');
            yield* admin.tap('8 хв');
            const [stored] = yield* db.select().from(gameRules).where(eq(gameRules.sessionId, sessionId));
            expect(stored?.teamCount).toBeNull();
            yield* openEditor(admin);
            yield* admin.tap('Рівні та кольори');
            yield* admin.tap('6 команд');
            yield* admin.tap('Інші дві');
            yield* admin.tap('Інші дві');
            expect(admin.labels().flat().join(' ')).toContain('🟠');
            yield* admin.tap('Готово');
            expect(admin.screen().text).toContain('🟠');
            yield* admin.tap('✅ Надіслати');
            expect(recorder.calls.some(call => call.payload.chat_id === -7805 && String(call.payload.text).includes('🟠'))).toBe(true);
            expect(yield* db.select().from(team).where(eq(team.sessionId, sessionId))).toHaveLength(6);
            const view = yield* records.load(sessionId);
            expect(view.rules).toMatchObject({ fieldCount: 2, minutes: 8 });
            expect(new Set(view.teams.map(t => t.badge)).size).toBe(6);
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );
});
