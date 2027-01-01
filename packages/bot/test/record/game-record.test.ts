import { layer, expect } from '@effect/vitest';
import { type SessionIdType, MembershipStatusEnum, RecordSourceEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { GameRecordService, PersonService, PersonMergeService, ErasureService, ResultService, TelegramAccountService } from '@rondo/core';
import { DbService, gamePost, attendance, AttendanceOutcomeEnum } from '@rondo/db';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { recordCallback } from '../../src/@generic/util/record-callback.util.ts';
import { runTeamsTick } from '../../src/update/task/run-teams-tick.task.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { gameGroup } from '../@generic/util/game-group.util.ts';
import { matchNight } from '../@generic/util/match-night.util.ts';
import { postedNight } from '../@generic/util/posted-night.util.ts';

const repairStalePost = Effect.fn('Test.repairStalePost')(function* (sessionId: SessionIdType, afterMinutes = 60) {
    const db = yield* DbService;
    const [row] = yield* db.select().from(gamePost).where(eq(gamePost.sessionId, sessionId));

    yield* runTeamsTick(DateTime.toDate(DateTime.makeUnsafe(testClock.kickOff + afterMinutes * 60_000)));
    return row?.shown;
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('the record of a game', it => {
    it.effect('asks the approver once, posts once and never again', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, group } = yield* postedNight(recorder, 'record-post', { adminId: 501, teams: 3 });
            const asked = admin.seen().length;
            yield* runTeamsTick(DateTime.toDate(DateTime.makeUnsafe(testClock.kickOff + 60 * 60_000)));
            yield* admin.press(`m:rs:${'A'.repeat(22)}`);

            expect(group.posts()).toBe(1);
            expect(admin.seen()).toHaveLength(asked);
            expect(group.post().text).toContain('Хто сьогодні переміг?');
            expect(group.post().buttons.map(({ text }) => text)).toStrictEqual([
                '🔴 Червоні',
                '🔵 Сині',
                '🟢 Зелені',
                '⚽ Мої голи',
                '➕ Матч'
            ]);
        })
    );

    it.effect('takes the winner with one tap and changes it only after a second player agrees', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, playerNumbered } = yield* postedNight(recorder, 'record-winner', { adminId: 502, teams: 3 });
            yield* group.tap(playerNumbered(0), 'Червоні');
            expect(group.post().text).toContain('🏆 <b>🔴 Червоні</b>');
            yield* group.tap(playerNumbered(1), 'Сині');
            expect(group.toast()).toContain('Чекаємо згоди');
            expect(group.post().text).toContain('🏆 <b>🔴 Червоні</b>');
            expect(group.post().text).toContain('Bohdan: 🏆 🔴 Червоні → 🔵 Сині');
            yield* group.tap(playerNumbered(2), 'Переглянути');
            yield* group.tapCard(playerNumbered(2), 'Сині');
            expect(group.post().text).toContain('🏆 <b>🔵 Сині</b>');
            expect(group.post().text).not.toContain('⏳');
        })
    );

    it.effect('keeps the goals of a player whose two profiles are merged', () =>
        recordTelegram(function* ({ recorder }) {
            const gameRecordService = yield* GameRecordService;
            const personService = yield* PersonService;
            const personMergeService = yield* PersonMergeService;

            const { group, playerNumbered, people, communityId, sessionId } = yield* postedNight(recorder, 'record-merge', {
                adminId: 513,
                teams: 3
            });
            yield* group.tap(playerNumbered(0), 'Мої голи');
            yield* group.tapCard(playerNumbered(0), '3');
            const intoPersonId = yield* personService.create({ communityId, displayName: 'Bruno', actorPersonId: null });
            yield* personMergeService.merge({
                communityId,
                fromPersonId: requiredId(people[0]),
                intoPersonId,
                actorPersonId: null,
                decidedBy: 513n
            });
            const { record, players } = yield* gameRecordService.load(sessionId);

            expect(record.totals).toStrictEqual(new Map([[intoPersonId, 3]]));
            expect(players.some(({ personId }) => personId === intoPersonId)).toBe(true);
        })
    );

    it.effect('takes the name of an erased player off the post', () =>
        recordTelegram(function* ({ recorder }) {
            const erasureService = yield* ErasureService;

            const { group, playerNumbered, people, communityId, sessionId } = yield* postedNight(recorder, 'record-erase', {
                adminId: 512,
                teams: 3
            });
            yield* group.tap(playerNumbered(0), 'Мої голи');
            yield* group.tapCard(playerNumbered(0), '3');
            expect(group.post().text).toContain('Andriy 3');
            yield* erasureService.erase({ communityId, personId: requiredId(people[0]) });
            expect(yield* repairStalePost(sessionId, 90 * 24 * 60)).toBeNull();

            expect(group.post().text).not.toContain('Andriy');
        })
    );

    it.effect('stops the taps of a player an admin marked as absent', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { group, playerNumbered, people, sessionId } = yield* postedNight(recorder, 'record-absent', { adminId: 514, teams: 3 });
            yield* db.insert(attendance).values({
                sessionId,
                personId: requiredId(people[0]),
                outcome: AttendanceOutcomeEnum.NO_SHOW,
                source: RecordSourceEnum.MANUAL
            });
            yield* group.tap(playerNumbered(0), 'Червоні');

            expect(group.post().text).toContain('Хто сьогодні переміг?');
        })
    );

    it.effect('shows the result an admin recorded, and repairs the post when that edit never left', () =>
        recordTelegram(function* ({ recorder }) {
            const resultService = yield* ResultService;

            const { group, playerNumbered, communityId, sessionId } = yield* postedNight(recorder, 'record-official', {
                adminId: 515,
                teams: 3
            });
            yield* group.tap(playerNumbered(0), 'Червоні');
            yield* resultService.record({
                communityId,
                sessionId,
                winner: 2,
                actorPersonId: null,
                now: DateTime.toDate(DateTime.makeUnsafe(testClock.kickOff + 60 * 60_000))
            });
            yield* runTeamsTick(DateTime.toDate(DateTime.makeUnsafe(testClock.kickOff + 60 * 60_000)));

            expect(group.post().text).toContain('🏆 <b>🔵 Сині</b>');
        })
    );

    it.effect('keeps own goals and the goals of others from a card only the player sees', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, playerNumbered } = yield* postedNight(recorder, 'record-goals', { adminId: 503, teams: 3 });
            yield* group.tap(playerNumbered(0), 'Мої голи');
            yield* group.tapCard(playerNumbered(0), '3');
            yield* group.tapCard(playerNumbered(0), '3');
            yield* group.tapCard(playerNumbered(0), 'Інший гравець');
            yield* group.tapCard(playerNumbered(0), 'Bohdan');
            yield* group.tapCard(playerNumbered(0), '1');
            expect(group.post().text).toContain('Голи: Andriy 3, Bohdan');
            yield* group.tap(playerNumbered(3), 'Мої голи');
            yield* group.tapCard(playerNumbered(3), '11+');
            yield* group.tapCard(playerNumbered(3), '12');
            expect(group.post().text).toContain('12');
            expect(group.posts()).toBe(1);
        })
    );

    it.effect('adds matches in any order, shows colours and counts three, one and no points', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, playerNumbered } = yield* postedNight(recorder, 'record-matches', { adminId: 504, teams: 3 });
            yield* group.tap(playerNumbered(4), 'Матч');
            yield* group.tapCard(playerNumbered(4), '🔴 – 🔵');
            yield* group.tapCard(playerNumbered(4), 'Інший рахунок');
            yield* group.tapCard(playerNumbered(4), '2');
            yield* group.tapCard(playerNumbered(4), '1');
            yield* group.tapCard(playerNumbered(4), '🔴 – 🟢');
            yield* group.tapCard(playerNumbered(4), '🔴 0:0 🟢');
            const { text } = group.post();
            expect(text).toContain('🏆 <b>🔴 Червоні</b>');
            expect(text).toContain('<tr><td>🔴 Червоні</td><td>2</td><td>2:1</td><td><b>4</b></td></tr>');
            expect(text).toContain('<tr><td>1</td><td>🔴 Червоні</td><td><b>2:1</b></td><td>🔵 Сині</td></tr>');
            yield* group.tapCard(playerNumbered(4), 'Скасувати 🔴 0:0 🟢');
            expect(group.post().text).toContain('Матчі (1)');
            expect(group.card().text).toContain('🗑 Прибрано: 🔴 0:0 🟢');
            expect(group.card().text).toContain('Уже є: 🔴 2:1 🔵');
            yield* group.tapCard(playerNumbered(4), 'Прибрати матч');
            yield* group.tapCard(playerNumbered(4), '1. 🔴 2:1 🔵');
            expect(group.post().text).not.toContain('Матчі');
        })
    );

    it.effect('refuses somebody who did not play', () =>
        recordTelegram(function* ({ recorder }) {
            const gameRecordService = yield* GameRecordService;
            const telegramAccountService = yield* TelegramAccountService;

            const { group, communityId, sessionId } = yield* postedNight(recorder, 'record-stranger', { adminId: 505, teams: 3 });
            yield* telegramAccountService.syncMember(communityId, { id: 99_505n, firstName: 'Stranger' }, MembershipStatusEnum.ACTIVE);
            yield* group.tap(99_505, 'Сині');
            yield* group.tap(99_506, 'Сині');
            expect(group.toast()).toContain('ті, хто грав');
            expect((yield* gameRecordService.load(sessionId)).entries).toHaveLength(0);
        })
    );

    it.effect('keeps the record when Telegram refuses the edit and repairs the post within the hour', () =>
        recordTelegram(function* ({ recorder }) {
            const gameRecordService = yield* GameRecordService;

            const { group, playerNumbered, sessionId } = yield* postedNight(recorder, 'record-repair', { adminId: 506, teams: 3 });
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Bad Gateway', { error_code: 502 }));
            yield* group.tap(playerNumbered(0), 'Зелені');
            recorder.failures.delete('editMessageText');
            expect(group.post().text).toContain('Хто сьогодні переміг?');
            expect((yield* gameRecordService.load(sessionId)).record.winner).toBe(3);
            expect(yield* repairStalePost(sessionId)).toBeNull();
            expect(group.post().text).toContain('🏆 <b>🟢 Зелені</b>');
        })
    );

    it.effect('lets the approver send a new post after somebody deleted it', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, group, playerNumbered } = yield* postedNight(recorder, 'record-deleted', { adminId: 509, teams: 3 });
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Bad Request: message to edit not found'));
            yield* group.tap(playerNumbered(0), 'Сині');
            recorder.failures.delete('editMessageText');
            yield* admin.tap('Назад');
            yield* admin.tap('Допис');
            yield* admin.tap('✅ Надіслати в «Games»');
            expect(group.posts()).toBe(2);
            expect(group.post().text).toContain('🏆 <b>🔵 Сині</b>');
        })
    );

    it.effect('never sends a second post by itself when Telegram does not answer', () =>
        recordTelegram(function* ({ recorder }) {
            const gameRecordService = yield* GameRecordService;

            const game = yield* matchNight('record-uncertain', { adminId: 507, groupChatId: -5070, teams: 2 });
            const admin = conversation(recorder, adminNumbered(507));
            yield* runTeamsTick(DateTime.toDate(DateTime.makeUnsafe(testClock.kickOff + 90 * 60_000)));
            recorder.failures.set('sendRichMessage', new Error('socket closed'));
            yield* admin.tap('✅ Надіслати');
            recorder.failures.delete('sendRichMessage');
            expect(admin.screen().text).toContain('Не знаю, чи дійшов допис');
            yield* runTeamsTick(DateTime.toDate(DateTime.makeUnsafe(testClock.kickOff + 60 * 60_000)));
            expect(gameGroup(recorder, -5070).posts()).toBe(0);
            yield* admin.tap('Нема, надіслати ще раз');
            expect(gameGroup(recorder, -5070).posts()).toBe(1);
            expect((yield* gameRecordService.load(game.sessionId)).teams).toHaveLength(2);
        })
    );

    it.effect('keeps a post up to date that arrived without an answer, once somebody taps it', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId } = yield* matchNight('record-adopted', { adminId: 511, groupChatId: -5110, teams: 2 });
            const admin = conversation(recorder, adminNumbered(511));
            const group = gameGroup(recorder, -5110);
            yield* runTeamsTick(DateTime.toDate(DateTime.makeUnsafe(testClock.kickOff + 90 * 60_000)));
            recorder.failures.set('sendRichMessage', new Error('socket closed'));
            yield* admin.tap('✅ Надіслати');
            recorder.failures.delete('sendRichMessage');
            yield* group.press(51_101, recordCallback.build(sessionId, 'w', 1), false);
            expect(group.post().text).toContain('🏆 <b>🔴 Червоні</b>');
            expect(group.posts()).toBe(0);
        })
    );

    it.effect('lets the author take a change back and another player decline it', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, playerNumbered } = yield* postedNight(recorder, 'record-decline', { adminId: 510, teams: 3 });
            yield* group.tap(playerNumbered(1), 'Червоні');
            yield* group.tap(playerNumbered(2), 'Сині');
            yield* group.tap(playerNumbered(2), 'Переглянути');
            yield* group.tapCard(playerNumbered(2), 'Скасувати');
            expect(group.post().text).not.toContain('Чекає на згоду');
            yield* group.tap(playerNumbered(2), 'Зелені');
            yield* group.tap(playerNumbered(3), 'Переглянути');
            yield* group.tapCard(playerNumbered(3), 'Червоні');
            expect(group.post().text).not.toContain('Чекає на згоду');
            expect(group.post().text).toContain('🏆 <b>🔴 Червоні</b>');
        })
    );

    it.effect('remembers the rules an admin chose for as many teams', () =>
        recordTelegram(function* ({ recorder }) {
            const gameRecordService = yield* GameRecordService;

            const { admin, sessionId } = yield* postedNight(recorder, 'record-rules', { adminId: 508, teams: 3 });
            expect((yield* gameRecordService.load(sessionId)).rules).toStrictEqual({
                minutes: 7,
                goalLimit: 2,
                drawRule: 'players_decide',
                winRule: 'winner_stays',
                fieldCount: 1
            });
            yield* admin.tap('Назад');
            yield* admin.tap('⚙️');
            yield* admin.tap('Нічия:');
            expect(admin.labels().flat()).not.toContain('👋 Ідуть обидві');
            yield* admin.tap('2 нічиї поспіль');
            yield* admin.tap('⚙️');
            yield* admin.tap('⏱');
            yield* admin.tap('8 хв');
            expect((yield* gameRecordService.load(sessionId)).rules).toMatchObject({ minutes: 8, drawRule: 'second_draw_leaves' });
        })
    );
});
