import { randomUUID } from 'node:crypto';

import { layer, expect } from '@effect/vitest';
import { type SessionIdType, LocaleEnum, MembershipStatusEnum, RecordSourceEnum } from '@rondo/contracts';
import { requiredId, testId } from '@rondo/contracts/testing';
import {
    toShortId,
    GameRecordService,
    PersonService,
    PersonMergeService,
    ErasureService,
    ResultService,
    TelegramAccountService
} from '@rondo/core';
import { DbService, gamePost, attendance, AttendanceOutcomeEnum } from '@rondo/db';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { recordCallback } from '../../src/@generic/util/record-callback.util.ts';
import { answerTo } from '../../src/record/handler/answer-to.handler.ts';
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
    it.effect('opens a German card from a Ukrainian group post', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, playerNumbered } = yield* postedNight(recorder, 'record-language', { adminId: 583, teams: 3 });
            const player = playerNumbered(0);
            const chat = conversation(recorder, player, 'en');
            yield* chat.type('/language');
            yield* chat.tap('Deutsch');
            yield* group.tap(player, 'Мої голи');
            expect(group.card().text).toContain('Wie viele Tore hast du in diesem Spiel geschossen?');
            yield* group.tapCard(player, '3');
            expect(group.toast()).toBe('Gespeichert');
            expect(group.post().text).toContain('Голи');
        })
    );

    it.effect('asks the approver once, posts once and never again', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, group } = yield* postedNight(recorder, 'record-post', { adminId: 501, teams: 3 });
            const asked = admin.seen().length;
            yield* runTeamsTick(DateTime.toDate(DateTime.makeUnsafe(testClock.kickOff + 60 * 60_000)));
            yield* admin.press(`m:rs:${'A'.repeat(22)}`);

            expect(group.posts()).toBe(1);
            expect(admin.seen()).toHaveLength(asked);
            expect(group.post().text).toContain('Яка команда найкраща в цій грі?');
            expect(group.post().buttons.map(({ text }) => text)).toStrictEqual([
                '➕ Матч',
                '⚽ Мої голи',
                '🔴 Червоні',
                '🔵 Сині',
                '🟢 Зелені'
            ]);
        })
    );

    it.effect('takes the winner with one tap and changes it only after a second player agrees', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, playerNumbered } = yield* postedNight(recorder, 'record-winner', { adminId: 502, teams: 3 });
            yield* testClock.setNow(testClock.kickOff + 90 * 60_000);
            yield* group.tap(playerNumbered(0), 'Червоні');
            expect(group.post().text).toContain('🏆 <b>🔴 Червоні</b>');
            yield* group.tap(playerNumbered(1), 'Сині');
            expect(group.toast()).toContain('Чекаємо згоди');
            expect(group.post().text).toContain('🏆 <b>🔴 Червоні</b>');
            expect(group.post().text).toContain('Bohdan пропонує зміну:\n🏆 🔴 Червоні → 🔵 Сині');
            yield* group.tap(playerNumbered(2), '⏳ Змінити переможця?');
            yield* group.tapCard(playerNumbered(2), 'Змінити');
            expect(group.post().text).toContain('🏆 <b>🔵 Сині</b>');
            expect(group.post().text).not.toContain('⏳');
        })
    );

    it.effect('keeps the vote and its buttons until all three teams have played', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, group, playerNumbered } = yield* postedNight(recorder, 'record-vote', { adminId: 518, teams: 3 });
            const service = yield* GameRecordService;
            const player = playerNumbered(0);
            yield* testClock.setNow(testClock.kickOff + 90 * 60_000);
            yield* group.tap(player, 'Сині');
            yield* group.tap(player, '➕ Матч');
            yield* group.tapCard(player, '🔴');
            expect(group.post().text).toContain('🏆 <b>🔵 Сині</b>');
            expect((yield* service.load(sessionId)).record.winner).toBe(2);
            yield* group.tap(player, 'Зелені');
            expect((yield* service.load(sessionId)).record.winner).toBe(3);
            yield* group.tapCard(player, '🔴');
            expect((yield* service.load(sessionId)).record.winner).toBe(1);
            expect(group.post().text).toContain('🏆 <b>🔴 Червоні</b>');
            expect(group.post().buttons.some(button => button.text.includes('Зелені'))).toBe(false);
        })
    );

    it.effect('undo names and removes B when the earlier start A finishes late and reopens', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, group, playerNumbered, people } = yield* postedNight(recorder, 'record-reopen', { adminId: 519, teams: 3 });
            const service = yield* GameRecordService;
            const now = new Date(testClock.kickOff);
            const first = { matchId: testId.match(randomUUID()), field: 1, teams: [1, 2] } as const;
            const second = { matchId: testId.match(randomUUID()), field: 1, teams: [2, 3] } as const;
            const bodies = [
                { kind: 'goal', ...first, side: 0 },
                { kind: 'goal', ...second, side: 1 },
                { kind: 'score', ...second, goals: [0, 1] },
                { kind: 'score', ...first, goals: [1, 0] },
                { kind: 'reopen', matchId: first.matchId }
            ] as const;
            const { record } = yield* service.addEntries({
                sessionId,
                now,
                personId: requiredId(people[0]),
                entries: bodies.map(body => ({ id: testId.entry(randomUUID()), body, happenedAt: now }))
            });
            expect(record.matches.at(-1)?.id).toBe(first.matchId);
            yield* group.tap(playerNumbered(0), '➕ Матч');
            yield* group.tapCard(playerNumbered(0), '↶ Скасувати 🔵 – 🟢');
            expect((yield* service.load(sessionId)).record.matches.map(match => match.id)).toStrictEqual([first.matchId]);
        })
    );

    it.effect('ignores a review when the proposer withdrew the removal before the lock was acquired', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, group, playerNumbered, people } = yield* postedNight(recorder, 'record-withdraw', {
                adminId: 520,
                teams: 3
            });
            const service = yield* GameRecordService;
            yield* group.tap(playerNumbered(0), '➕ Матч');
            yield* group.tapCard(playerNumbered(0), '🔴');
            yield* group.tapCard(playerNumbered(1), '↶ Скасувати');
            const view = yield* service.load(sessionId);
            const entryId = requiredId(view.record.waiting[0]?.entryId);
            yield* group.tap(playerNumbered(1), '⏳ Прибрати матч');
            yield* group.tapCard(playerNumbered(1), 'Скасувати');
            const personId = requiredId(people[2]);
            const id = testId.entry(randomUUID());
            const now = new Date(testClock.kickOff);
            const answer = yield* answerTo('y', {
                id,
                view,
                user: { personId, locale: LocaleEnum.UK },
                args: [toShortId(entryId)],
                add: (body, isCurrent) =>
                    service.addEntries({
                        sessionId,
                        personId,
                        now,
                        ...(isCurrent ? { isCurrent } : {}),
                        entries: [{ id, body, happenedAt: now }]
                    })
            });
            expect(answer.toast).toBe('Дані змінилися. Показую актуальні.');
            const current = yield* service.load(sessionId);
            expect(current.record.matches).toHaveLength(1);
            expect(current.record.waiting).toHaveLength(0);
            expect(current.entries).toHaveLength(view.entries.length + 1);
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
            const accounts = yield* TelegramAccountService;
            const source = BigInt(playerNumbered(0));
            yield* accounts.chooseLanguage(source, LocaleEnum.DE);
            const intoPersonId = yield* personService.create({ communityId, displayName: 'Bruno', actorPersonId: null });
            yield* personMergeService.merge({
                communityId,
                fromPersonId: requiredId(people[0]),
                intoPersonId,
                actorPersonId: null,
                decidedBy: 513n
            });
            const { record, players } = yield* gameRecordService.load(sessionId);

            expect(yield* accounts.localeOf(source, 'uk')).toBe(LocaleEnum.DE);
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

            expect(group.post().text).toContain('Яка команда найкраща в цій грі?');
        })
    );

    it.effect('shows the result an admin recorded, and repairs the post when that edit never left', () =>
        recordTelegram(function* ({ recorder }) {
            const resultService = yield* ResultService;

            const { group, playerNumbered, communityId, sessionId } = yield* postedNight(recorder, 'record-official', {
                adminId: 515,
                teams: 3
            });
            yield* testClock.setNow(testClock.kickOff + 90 * 60_000);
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
            expect(group.card().text).toContain('У групі видно трьох найкращих.');
            yield* group.tapCard(playerNumbered(0), '3');
            expect(recorder.calls.filter(call => call.method === 'deleteEphemeralMessage')).toHaveLength(1);
            yield* group.tap(playerNumbered(0), 'Мої голи');
            yield* group.tapCard(playerNumbered(0), 'Інший гравець');
            yield* group.tapCard(playerNumbered(0), 'Bohdan');
            yield* group.tapCard(playerNumbered(0), '1');
            expect(group.post().text).toContain('Голи: Andriy 3, Bohdan 1');
            yield* group.tap(playerNumbered(3), 'Мої голи');
            yield* group.tapCard(playerNumbered(3), 'Більше');
            expect(group.card().buttons.map(button => button.text)).toStrictEqual([
                ...Array.from({ length: 10 }, (_, index) => String(index + 12)),
                '⬅️ Назад',
                'Інший гравець',
                'Закрити'
            ]);
            yield* group.tapCard(playerNumbered(3), '12');
            expect(recorder.calls.filter(call => call.method === 'deleteEphemeralMessage')).toHaveLength(2);
            expect(group.post().text).toContain('12');
            yield* group.tap(playerNumbered(3), 'Мої голи');
            expect(group.card().buttons[0]?.text).toBe('✓ 12');
            expect(group.card().text).not.toContain('У групі видно');
            yield* group.tapCard(playerNumbered(3), 'Назад');
            yield* group.tapCard(playerNumbered(3), '0');
            expect(group.post().text).not.toContain('Hryhoriy 12');
            yield* group.tap(playerNumbered(0), 'Мої голи');
            yield* group.tapCard(playerNumbered(0), 'Інший гравець');
            yield* group.tapCard(playerNumbered(0), 'Vasyl');
            yield* group.tapCard(playerNumbered(0), 'Більше');
            yield* group.tapCard(playerNumbered(0), '21');
            expect(group.post().text).toContain('Vasyl 21');
            yield* group.tap(playerNumbered(4), 'Мої голи');
            yield* group.tapCard(playerNumbered(4), '2');
            expect(group.post().text).toContain('Голи: Vasyl 21, Andriy 3, Dmytro 2, ще 1 гравець');
            expect(group.posts()).toBe(1);
        })
    );

    it.effect('counts pending changes and names the remaining one after a decision', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, playerNumbered } = yield* postedNight(recorder, 'record-reviews', { adminId: 516, teams: 3 });
            yield* group.tap(playerNumbered(0), '➕ Матч');
            yield* group.tapCard(playerNumbered(0), '🔴');
            yield* group.tap(playerNumbered(1), '➕ Матч');
            yield* group.tapCard(playerNumbered(1), '↶');
            for (const index of [1, 2]) {
                yield* group.tap(playerNumbered(index), 'Мої голи');
                yield* group.tapCard(playerNumbered(index), 'Інший гравець');
                yield* group.tapCard(playerNumbered(index), 'Andriy');
                yield* group.tapCard(playerNumbered(index), String(index));
            }
            yield* group.tap(playerNumbered(3), '⏳ На згоду: 2');
            yield* group.tapCard(playerNumbered(3), 'Ні, лишити');
            expect(group.toast()).toBe('Лишили матч 1');
            expect(group.post().buttons.at(-1)?.text).toBe('⏳ Змінити голи?');
        })
    );

    it.effect('adds matches in any order, shows colours and counts three, one and no points', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, playerNumbered } = yield* postedNight(recorder, 'record-matches', { adminId: 504, teams: 3 });
            yield* testClock.setNow(testClock.kickOff + 90 * 60_000);
            yield* group.tap(playerNumbered(4), 'Матч');
            yield* group.tapCard(playerNumbered(4), 'Рахунок');
            yield* group.tapCard(playerNumbered(4), 'Інший рахунок');
            yield* group.tapCard(playerNumbered(4), '2');
            yield* group.tapCard(playerNumbered(4), '1');
            yield* group.tapCard(playerNumbered(4), 'Інша пара');
            yield* group.tapCard(playerNumbered(4), '🔴 Червоні – 🟢 Зелені');
            yield* group.tapCard(playerNumbered(4), 'Рахунок');
            yield* group.tapCard(playerNumbered(4), '🔴 0:0 🟢');
            const { text } = group.post();
            expect(text).toContain('🏆 <b>🔴 Червоні</b>');
            expect(text).toContain('<tr><td>🔴 Червоні</td><td>2</td><td>2:1</td><td><b>4</b></td></tr>');
            expect(text).toContain('<tr><td>1</td><td>🔴 <b>2:1</b> 🔵</td></tr>');
            yield* group.tapCard(playerNumbered(4), '↶');
            expect(group.post().text).toContain('Матчі (1)');
            expect(group.card().text).toContain('🗑 Прибрано: 🔴 0:0 🟢');
            expect(group.card().text).toContain('Матч 2 · 🔴 Червоні – 🟢 Зелені');
            expect(group.post().text).not.toContain('🏆');
            yield* group.tapCard(playerNumbered(4), 'Інша пара');
            yield* group.tapCard(playerNumbered(4), '🗑 Прибрати');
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
            yield* testClock.setNow(testClock.kickOff + 90 * 60_000);
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Bad Gateway', { error_code: 502 }));
            yield* group.tap(playerNumbered(0), 'Зелені');
            recorder.failures.delete('editMessageText');
            expect(group.post().text).toContain('Яка команда найкраща в цій грі?');
            expect((yield* gameRecordService.load(sessionId)).record.winner).toBe(3);
            expect(yield* repairStalePost(sessionId)).toBeNull();
            expect(group.post().text).toContain('🏆 <b>🟢 Зелені</b>');
        })
    );

    it.effect('lets the approver send a new post after somebody deleted it', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, group, playerNumbered } = yield* postedNight(recorder, 'record-deleted', { adminId: 509, teams: 3 });
            yield* testClock.setNow(testClock.kickOff + 90 * 60_000);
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
            yield* testClock.setNow(testClock.kickOff + 90 * 60_000);
            yield* group.press(51_101, recordCallback.build(sessionId, 'w', 1), false);
            expect(group.post().text).toContain('🏆 <b>🔴 Червоні</b>');
            expect(group.posts()).toBe(0);
        })
    );

    it.effect('lets the author take a change back and another player decline it', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, playerNumbered } = yield* postedNight(recorder, 'record-decline', { adminId: 510, teams: 3 });
            yield* testClock.setNow(testClock.kickOff + 90 * 60_000);
            yield* group.tap(playerNumbered(1), 'Червоні');
            yield* group.tap(playerNumbered(2), 'Сині');
            yield* group.tap(playerNumbered(2), '⏳ Змінити переможця?');
            yield* group.tapCard(playerNumbered(2), 'Скасувати');
            expect(group.post().buttons.some(button => button.text.startsWith('⏳'))).toBe(false);
            yield* group.tap(playerNumbered(2), 'Зелені');
            yield* group.tap(playerNumbered(3), '⏳ Змінити переможця?');
            yield* group.tapCard(playerNumbered(3), 'Ні, лишити');
            expect(group.post().buttons.some(button => button.text.startsWith('⏳'))).toBe(false);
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
