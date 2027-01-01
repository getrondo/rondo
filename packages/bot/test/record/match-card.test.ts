import { layer, expect } from '@effect/vitest';
import { DrawRuleEnum, WinRuleEnum } from '@rondo/contracts';
import { GameRecordService, toShortId } from '@rondo/core';
import { recordTelegram } from '@rondo/telegram/testing';

import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { postedNight } from '../@generic/util/posted-night.util.ts';

layer(MenuTestLayer, { timeout: 120_000, excludeTestServices: true })('the private match card', it => {
    it.effect('records twelve matches in twelve taps after opening the card', () =>
        recordTelegram(function* ({ recorder }) {
            const service = yield* GameRecordService;
            const { group, playerNumbered, sessionId } = yield* postedNight(recorder, 'quick-evening', { adminId: 801, teams: 3 });
            const player = playerNumbered(0);
            yield* group.tap(player, 'Сині');
            yield* group.tap(player, '➕ Матч');
            const start = recorder.calls.length;
            for (let index = 0; index < 12; index += 1) {
                expect(
                    group
                        .card()
                        .buttons.slice(0, 3)
                        .map(button => button.text)
                ).toStrictEqual(['🔴', '🤝', index % 2 === 0 ? '🔵' : '🟢']);
                yield* group.tapCard(player, '🔴');
            }
            expect(recorder.calls.slice(start).filter(call => call.method === 'answerCallbackQuery')).toHaveLength(12);
            const view = yield* service.load(sessionId);
            expect(view.record.matches).toHaveLength(12);
            expect(view.standings[0]).toMatchObject({ team: 1, played: 12, points: 36, scored: 0, missed: 0 });
            expect(group.post().buttons.map(button => button.text)).toStrictEqual(['➕ Матч', '⚽ Мої голи']);
            expect(group.post().text).toContain('🔴 перемогли 🔵');
            expect(group.post().text).not.toContain('0:0');
            expect(group.card().text).toContain('🔴 перемогли 🟢');
        })
    );

    it.effect('redraws a stale card and keeps an objection to undo until a second player agrees', () =>
        recordTelegram(function* ({ recorder }) {
            const service = yield* GameRecordService;
            const { group, playerNumbered, sessionId } = yield* postedNight(recorder, 'quick-race', { adminId: 802, teams: 3 });
            const first = playerNumbered(0);
            const second = playerNumbered(1);
            yield* group.tap(first, '➕ Матч');
            const data = group.card().buttons[0]?.callback_data ?? '';
            yield* group.tap(second, '➕ Матч');
            const blue = group.card().buttons[2]?.callback_data ?? '';
            yield* group.tapCard(second, '🔵');
            yield* group.press(first, data, true);
            expect(group.toast()).toBe('Уже записано: 🔵 перемогли 🔴');
            expect(group.card().text).toContain('Уже записано: 🔵 перемогли 🔴');
            expect(group.card().text).not.toContain('✅');
            expect(group.card().buttons[0]?.text).toBe('🔵');
            yield* group.press(second, blue, true);
            expect(group.card().text).toContain('✅ 🔵 перемогли 🔴');
            expect((yield* service.load(sessionId)).entries).toHaveLength(1);
            const undo = group.card().buttons.find(button => button.text === '↶ Скасувати 🔴 – 🔵')?.callback_data ?? '';
            yield* group.press(first, undo, true);
            expect(group.toast()).toContain('Чекаємо згоди');
            expect(group.card().text).toContain('⏳ Прибрати матч 1: чекає на згоду');
            expect(group.card().buttons.map(button => button.text)).not.toContain('↶ Скасувати 🔴 – 🔵');
            yield* group.press(first, undo, true);
            expect((yield* service.load(sessionId)).entries).toHaveLength(2);
            yield* group.tap(playerNumbered(2), '⏳ Прибрати матч 1?');
            expect(group.card().text).toContain('🔵 перемогли 🔴');
            const start = recorder.calls.length;
            yield* group.tapCard(playerNumbered(2), 'Прибрати');
            expect(recorder.calls.slice(start).filter(call => call.method === 'deleteEphemeralMessage')).toHaveLength(1);
            expect(group.toast()).toBe('Матч 1 прибрано');
            expect((yield* service.load(sessionId)).record.matches).toHaveLength(0);
        })
    );

    it.effect('leaves a score optional for two teams and closes own goals with the second tap', () =>
        recordTelegram(function* ({ recorder }) {
            const { group, playerNumbered } = yield* postedNight(recorder, 'quick-two', { adminId: 803, teams: 2 });
            const player = playerNumbered(0);
            expect(group.post().buttons.map(button => button.text)).toStrictEqual([
                '🔴 Червоні',
                '🔵 Сині',
                '🤝 Нічия',
                '⚽ Мої голи',
                'Рахунок'
            ]);
            yield* testClock.setNow(testClock.kickOff + 90 * 60_000);
            yield* group.tap(player, 'Нічия');
            expect(group.post().text).toContain('🤝 Нічия');
            expect(group.post().text).not.toContain('🏆');
            const start = recorder.calls.length;
            yield* group.tap(player, 'Мої голи');
            expect(group.card().buttons.map(button => button.text)).toStrictEqual([
                ...Array.from({ length: 12 }, (_, index) => String(index)),
                'Більше',
                'Інший гравець',
                'Закрити'
            ]);
            yield* group.tapCard(player, '11');
            expect(recorder.calls.slice(start).filter(call => call.method === 'answerCallbackQuery')).toHaveLength(2);
            expect(recorder.calls.slice(start).filter(call => call.method === 'deleteEphemeralMessage')).toHaveLength(1);
            expect(group.post().text).toContain('Andriy 11');
            yield* group.tap(player, 'Рахунок');
            yield* group.tapCard(player, '7');
            yield* group.tapCard(player, '5');
            expect(group.post().text).toContain('🏆 🔴 Червоні <b>7:5</b> 🔵 Сині');
            expect(group.post().buttons.map(button => button.text)).toStrictEqual(['⚽ Мої голи', 'Змінити рахунок']);
            expect(recorder.calls.filter(call => call.method === 'deleteEphemeralMessage')).toHaveLength(2);
            yield* group.tap(player, 'Змінити рахунок');
            yield* group.tapCard(player, '7');
            yield* group.tapCard(player, '7');
            expect(group.post().text).toContain('🤝 🔴 Червоні <b>7:7</b> 🔵 Сині');
            expect(group.post().text).not.toContain('<table>');
            yield* group.tap(player, 'Змінити рахунок');
            yield* group.tapCard(player, 'Більше');
            yield* group.tapCard(player, '12');
            yield* group.tapCard(player, 'Більше');
            yield* group.tapCard(player, '13');
            expect(group.post().text).toContain('🏆 🔵 Сині <b>13:12</b> 🔴 Червоні');
            yield* group.tap(player, 'Змінити рахунок');
            yield* group.tapCard(player, '🗑 Прибрати матч');
            const before = recorder.calls.length;
            yield* group.tapCard(player, '1. 🔴 12:13 🔵');
            expect(recorder.calls.slice(before).some(call => call.method === 'deleteEphemeralMessage')).toBe(true);
            expect(group.post().buttons.map(button => button.text)).toContain('Рахунок');
            expect(group.post().text).not.toContain('13:12');
        })
    );

    it.effect('redraws a released score button with only a match id without writing a match', () =>
        recordTelegram(function* ({ recorder }) {
            const service = yield* GameRecordService;
            const { group, playerNumbered, sessionId } = yield* postedNight(recorder, 'quick-legacy', { adminId: 808, teams: 3 });
            const player = playerNumbered(0);
            yield* group.tap(player, '➕ Матч');
            yield* group.tapCard(player, '🔴');
            const legacy = `r:${toShortId(sessionId)}:s:1-2:2:0:${toShortId('919ab2c3-0000-7000-8000-000000000001')}`;
            yield* group.press(player, legacy, true);
            expect((yield* service.load(sessionId)).entries).toHaveLength(1);
            expect(group.card().text).toContain('Матч 2');
        })
    );

    it.effect('keeps three-team draws across reopening and ignores an old score button', () =>
        recordTelegram(function* ({ recorder }) {
            const service = yield* GameRecordService;
            const { group, playerNumbered, sessionId } = yield* postedNight(recorder, 'quick-three', { adminId: 804, teams: 3 });
            const player = playerNumbered(0);
            yield* group.tap(player, '➕ Матч');
            yield* group.tapCard(player, 'Рахунок');
            const old = group.card().buttons[0]?.callback_data ?? '';
            yield* group.tap(player, '➕ Матч');
            yield* group.tapCard(player, '🤝');
            expect(group.card().text).toContain('✅ 🔴 🤝 🔵');
            yield* group.tap(player, '➕ Матч');
            expect(group.card().text).toContain('🔴 🤝 🔵 записано. Хто лишається?');
            expect(group.card().buttons.map(button => button.text)).toStrictEqual([
                '🔴 лишається',
                '🔵 лишається',
                'Інша пара / 🗑',
                '↶ Скасувати 🔴 – 🔵',
                'Закрити'
            ]);
            yield* group.tapCard(player, '🔴');
            yield* group.press(player, old, true);
            expect(group.toast()).toBe('Уже записано: 🔴 🤝 🔵');
            expect(
                group
                    .card()
                    .buttons.slice(0, 3)
                    .map(button => button.text)
            ).toStrictEqual(['🔴', '🤝', '🟢']);
            expect((yield* service.load(sessionId)).record.matches).toHaveLength(1);
            yield* group.tapCard(player, '↶');
            expect((yield* service.load(sessionId)).record.matches).toHaveLength(0);
            yield* group.press(player, old, true);
            expect(group.toast()).toBe('Дані змінилися. Показую актуальні.');
        })
    );

    it.effect('undo restores the manual pair even when a previous draw has no decision', () =>
        recordTelegram(function* ({ recorder }) {
            const service = yield* GameRecordService;
            const { group, playerNumbered, sessionId } = yield* postedNight(recorder, 'quick-draw-undo', { adminId: 881, teams: 3 });
            const player = playerNumbered(0);
            yield* group.tap(player, '➕ Матч');
            yield* group.tapCard(player, '🤝');
            yield* group.tapCard(player, 'Інша пара / 🗑');
            expect(
                group
                    .card()
                    .buttons.slice(0, 3)
                    .map(button => button.text)
            ).toStrictEqual(['🔴 Червоні – 🔵 Сині', '🔴 Червоні – 🟢 Зелені', '🔵 Сині – 🟢 Зелені']);
            yield* group.tapCard(player, '🔴 Червоні – 🟢 Зелені');
            yield* group.tapCard(player, '🔴');
            yield* group.tapCard(player, '↶ Скасувати 🔴 – 🟢');
            expect(
                group
                    .card()
                    .buttons.slice(0, 3)
                    .map(button => button.text)
            ).toStrictEqual(['🔴', '🤝', '🟢']);
            yield* group.tapCard(player, '🟢');
            expect((yield* service.load(sessionId)).record.matches).toMatchObject([
                { teams: [1, 2], winner: 0 },
                { teams: [1, 3], winner: 3 }
            ]);
        })
    );

    it.effect.each([3, 4].flatMap(teams => Object.values(DrawRuleEnum).map((rule, index) => ({ teams, rule, index }))))(
        'follows $rule for $teams teams and lets the player correct a pair',
        ({ teams, rule, index }) =>
            recordTelegram(function* ({ recorder }) {
                const service = yield* GameRecordService;
                const { group, playerNumbered, sessionId } = yield* postedNight(recorder, `quick-${teams}-${rule}`, {
                    adminId: 810 + (teams - 3) * 6 + index,
                    teams,
                    rules: { drawRule: rule }
                });
                const player = playerNumbered(0);
                yield* group.tap(player, '➕ Матч');
                yield* group.tapCard(player, '🤝');
                expect((yield* service.load(sessionId)).record.matches).toHaveLength(1);
                if (rule === DrawRuleEnum.UNTIL_LOSS) {
                    expect(
                        group
                            .card()
                            .buttons.slice(0, 3)
                            .map(button => button.text)
                    ).toStrictEqual(['🔴', '🤝', '🔵']);
                } else if (rule === DrawRuleEnum.BOTH_LEAVE && teams === 4) {
                    expect(
                        group
                            .card()
                            .buttons.slice(0, 3)
                            .map(button => button.text)
                    ).toStrictEqual(['🟢', '🤝', '🟡']);
                } else {
                    expect(group.card().text).toContain('Хто лишається');
                    yield* group.tapCard(player, '🔵');
                    expect(
                        group
                            .card()
                            .buttons.slice(0, 3)
                            .map(button => button.text)
                    ).toStrictEqual(['🔵', '🤝', '🟢']);
                }
                yield* group.tapCard(player, 'Інша пара');
                const badge = teams === 4 ? '🟡' : '🟢';
                yield* group.tapCard(player, teams === 4 ? '🔴 – 🟡' : '🔴 Червоні – 🟢 Зелені');
                yield* group.tapCard(player, badge);
                expect((yield* service.load(sessionId)).record.matches.at(-1)).toMatchObject({ teams: [1, teams], winner: teams });
                yield* group.tapCard(player, '↶');
                expect((yield* service.load(sessionId)).record.matches).toHaveLength(1);
                expect(
                    group
                        .card()
                        .buttons.slice(0, 3)
                        .map(button => button.text)
                ).toStrictEqual(['🔴', '🤝', badge]);
                yield* group.tapCard(player, '🔴');
                expect((yield* service.load(sessionId)).record.matches.at(-1)).toMatchObject({ teams: [1, teams], winner: 1 });
            })
    );

    it.effect.each([
        { limit: 2, winRule: WinRuleEnum.TWO_IN_A_ROW },
        { limit: 3, winRule: WinRuleEnum.THREE_IN_A_ROW }
    ])('rests the winner after $limit wins without scores on one active pitch', ({ limit, winRule }) =>
        recordTelegram(function* ({ recorder }) {
            const { group, playerNumbered } = yield* postedNight(recorder, `quick-limit-${limit}`, {
                adminId: 850 + limit,
                teams: 3,
                fieldsPlanned: 2,
                rules: { winRule }
            });
            const player = playerNumbered(0);
            yield* group.tap(player, '➕ Матч');
            expect(group.card().buttons.some(button => button.text.includes('Поле'))).toBe(false);
            for (let turn = 0; turn < limit; turn += 1) {
                yield* group.tapCard(player, '🔴');
            }
            expect(
                group
                    .card()
                    .buttons.slice(0, 3)
                    .map(button => button.text)
            ).toStrictEqual(limit === 2 ? ['🟢', '🤝', '🔵'] : ['🔵', '🤝', '🟢']);
        })
    );

    it.effect('keeps the other field playable while two teams decide a draw', () =>
        recordTelegram(function* ({ recorder }) {
            const service = yield* GameRecordService;
            const { group, playerNumbered, sessionId } = yield* postedNight(recorder, 'quick-draw-fields', {
                adminId: 879,
                teams: 6,
                fieldsPlanned: 2
            });
            const player = playerNumbered(0);
            yield* group.tap(player, '➕ Матч');
            const picker = group.card().buttons.find(button => button.text === 'Рахунок')?.callback_data ?? '';
            yield* group.tapCard(player, '1 🤝');
            const draw = '<b>Поле 1 · 🔴 🤝 🔵 Хто лишається?</b>';
            expect(group.card().text).toContain(draw);
            expect(group.card().buttons.map(button => button.text)).toContain('Рахунок: поле 2');
            yield* group.press(player, picker, true);
            expect(group.card().text).toContain('Поле 2');
            expect(group.card().buttons.map(button => button.text)).toContain('🟢 2:0 🟡');
            yield* group.tap(player, '➕ Матч');
            yield* group.tapCard(player, '🟢');
            expect(group.card().text).toContain(draw);
            expect(group.card().text).toContain('Поле 2 · 🟢 перемогли 🟡');
            const other = group
                .card()
                .buttons.slice(2, 5)
                .map(button => button.text);
            yield* group.tapCard(player, '🔴 лишається');
            expect(
                group
                    .card()
                    .buttons.slice(3, 6)
                    .map(button => button.text)
            ).toStrictEqual(other);
            expect((yield* service.load(sessionId)).record.matches.map(match => match.field)).toStrictEqual([1, 2]);
            yield* group.tapCard(player, 'Інша пара');
            yield* group.tapCard(player, 'Поле 2');
            yield* group.tapCard(player, '🗑 Прибрати');
            const remove = group.card().buttons[0]?.callback_data ?? '';
            yield* group.press(player, remove, true);
            expect(group.card().text).toContain('🗑 Прибрано: Поле 2 · 🟢 перемогли 🟡');
            yield* group.press(player, remove, true);
            expect(group.toast()).toBe('Дані змінилися. Показую актуальні.');
            expect((yield* service.load(sessionId)).record.matches.map(match => match.field)).toStrictEqual([1]);
        })
    );

    it.effect.each([4, 6])('plays a round robin by taps on two pitches with %i teams', teams =>
        recordTelegram(function* ({ recorder }) {
            const service = yield* GameRecordService;
            const { group, playerNumbered, sessionId } = yield* postedNight(recorder, `quick-rounds-${teams}`, {
                adminId: 860 + teams,
                teams,
                fieldsPlanned: 2,
                rules: { winRule: WinRuleEnum.ROUND_ROBIN }
            });
            const player = playerNumbered(0);
            expect(
                group
                    .post()
                    .buttons.slice(0, 2)
                    .map(button => button.text)
            ).toStrictEqual(['➕ Матч', '⚽ Мої голи']);
            yield* group.tap(player, '➕ Матч');
            const rounds = teams === 4 ? 3 : 15;
            for (let round = 0; round < rounds; round += 1) {
                for (const index of [0, -1]) {
                    const draws = group.card().buttons.filter(button => button.text.includes('🤝') && !button.text.startsWith('↶'));
                    yield* group.press(player, draws.at(index)?.callback_data ?? '', true);
                    expect(group.card().text).not.toContain('Хто лишається');
                }
            }
            const { matches } = (yield* service.load(sessionId)).record;
            expect(matches).toHaveLength(rounds * 2);
            expect(new Set(matches.map(match => match.teams.toSorted().join('-'))).size).toBe((teams * (teams - 1)) / 2);
            for (let index = 0; index < matches.length; index += 2) {
                expect(new Set(matches.slice(index, index + 2).flatMap(match => match.teams)).size).toBe(4);
            }
        })
    );

    it.effect('waits for the other field with four teams unless a player chooses a pair', () =>
        recordTelegram(function* ({ recorder }) {
            const service = yield* GameRecordService;
            const { group, playerNumbered, sessionId } = yield* postedNight(recorder, 'quick-wait', {
                adminId: 880,
                teams: 4,
                fieldsPlanned: 2
            });
            const player = playerNumbered(0);
            yield* group.tap(player, '➕ Матч');
            const picker = group.card().buttons.find(button => button.text === 'Рахунок')?.callback_data ?? '';
            yield* group.tapCard(player, '🔴');
            expect(group.card().text).toContain('Поле 1: чекаємо поле\u00A02');
            expect(group.card().buttons.map(button => button.text)).toStrictEqual([
                '🟢',
                '🤝',
                '🟡',
                'Рахунок: поле 2',
                'Інша пара / 🗑',
                '↶ Скасувати 🔴 – 🔵',
                'Закрити'
            ]);
            yield* group.press(player, picker, true);
            expect(group.card().buttons.map(button => button.text)).toContain('🟢 2:0 🟡');
            yield* group.tap(player, '➕ Матч');
            yield* group.tapCard(player, 'Рахунок');
            expect(group.card().text).toContain('Поле 2');
            expect(group.card().buttons.map(button => button.text)).toContain('🟢 2:0 🟡');
            yield* group.tapCard(player, 'Назад');
            yield* group.tapCard(player, 'Інша пара');
            yield* group.tapCard(player, 'Поле 1');
            yield* group.tapCard(player, '🔴 – 🟡');
            yield* group.tapCard(player, '🟡');
            yield* group.tapCard(player, '↶ Скасувати 🔴 – 🟡');
            yield* group.tapCard(player, '🔴');
            const corrected = (yield* service.load(sessionId)).record.matches;
            expect(corrected.map(match => match.field)).toStrictEqual([1, 1]);
            expect(corrected.at(-1)).toMatchObject({ teams: [1, 4], winner: 1 });
            expect(group.card().text).toContain('Поле 1: чекаємо поле\u00A02');
            yield* group.tapCard(player, '🟢');
            yield* group.tapCard(player, '🔵');
            expect((yield* service.load(sessionId)).record.matches.at(-1)).toMatchObject({ field: 2, teams: [2, 3], winner: 2 });
            expect(group.card().text).not.toContain('чекаємо');
        })
    );

    it.effect('keeps teams apart when one field is entered three rounds ahead', () =>
        recordTelegram(function* ({ recorder }) {
            const service = yield* GameRecordService;
            const { group, playerNumbered, sessionId } = yield* postedNight(recorder, 'quick-ahead', {
                adminId: 805,
                teams: 6,
                fieldsPlanned: 2
            });
            const player = playerNumbered(0);
            yield* group.tap(player, '➕ Матч');
            const first = group.card().buttons[0]?.callback_data ?? '';
            for (let round = 0; round < 3; round += 1) {
                yield* group.press(player, group.card().buttons[3]?.callback_data ?? '', true);
            }
            yield* group.press(player, first, true);
            yield* group.tapCard(player, '↶');
            expect((yield* service.load(sessionId)).record.matches.map(match => match.field)).toStrictEqual([2, 2, 2]);
            for (let round = 0; round < 3; round += 1) {
                yield* group.press(player, group.card().buttons[0]?.callback_data ?? '', true);
            }
            const { matches } = (yield* service.load(sessionId)).record;
            expect(matches.map(match => match.field)).toStrictEqual([2, 2, 2, 1, 1, 1]);
            for (const [index, match] of matches.slice(3).entries()) {
                expect(new Set([...match.teams, ...(matches[index]?.teams ?? [])]).size).toBe(4);
            }
        })
    );

    it.effect.each([
        { teams: 4, fieldCount: 1 },
        { teams: 4, fieldCount: 2 },
        { teams: 6, fieldCount: 1 },
        { teams: 6, fieldCount: 2 }
    ])('rotates $teams teams on $fieldCount fields', ({ teams, fieldCount }) =>
        recordTelegram(function* ({ recorder }) {
            const service = yield* GameRecordService;
            const { group, playerNumbered, sessionId } = yield* postedNight(recorder, `quick-${teams}-${fieldCount}`, {
                adminId: 820 + teams * 2 + fieldCount,
                teams,
                fieldsPlanned: fieldCount
            });
            const player = playerNumbered(0);
            if (teams === 6) {
                expect(group.post().buttons.map(button => button.text)).toContain('🟠 Помаранчеві');
            }
            yield* group.tap(player, '➕ Матч');
            expect(group.card().text.includes('Поле 2')).toBe(fieldCount === 2);
            const start = recorder.calls.length;
            for (let round = 0; round < 4; round += 1) {
                yield* group.press(player, group.card().buttons[0]?.callback_data ?? '', true);
                if (fieldCount === 2) {
                    yield* group.press(player, group.card().buttons[teams === 4 ? 0 : 3]?.callback_data ?? '', true);
                }
            }
            const { record } = yield* service.load(sessionId);
            expect(record.matches).toHaveLength(4 * fieldCount);
            expect(recorder.calls.slice(start).filter(call => call.method === 'answerCallbackQuery')).toHaveLength(4 * fieldCount);
            const first = record.matches.filter(match => match.field === 1);
            const second = record.matches.filter(match => match.field === 2);
            expect(first).toHaveLength(4);
            expect(second).toHaveLength(4 * (fieldCount - 1));
            expect(first[0]?.teams).toStrictEqual([1, 2]);
            expect(first[1]?.teams).not.toStrictEqual([1, 2]);
            for (const [index, match] of second.entries()) {
                expect(new Set([...match.teams, ...(first[index]?.teams ?? [])]).size).toBe(4);
            }
            if (fieldCount === 2) {
                yield* group.tapCard(player, 'Інша пара');
                yield* group.tapCard(player, 'Поле 2');
                yield* group.tapCard(player, '🔴 – 🔵');
                yield* group.tapCard(player, 'Рахунок');
                yield* group.tapCard(player, 'Поле 2');
                yield* group.tapCard(player, '🔴 2:1 🔵');
                expect((yield* service.load(sessionId)).record.matches.at(-1)).toMatchObject({ teams: [1, 2], field: 2, score: [2, 1] });
            }
        })
    );
});
