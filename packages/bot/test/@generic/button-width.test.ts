import { layer, expect } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { DrawRuleEnum, LocaleEnum, WinRuleEnum } from '@rondo/contracts';
import { SessionService, TelegramAccountService } from '@rondo/core';
import { DbService, venue } from '@rondo/db';
import { recordingTest, makeRecorder } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { buttonBudget } from '../../src/@generic/util/button-budget.util.ts';
import { labelWidth } from '../../src/@generic/util/label-width.util.ts';
import { rulesScreen } from '../../src/record/screen/rules.screen.ts';
import { recordText } from '../../src/record/util/record-text.util.ts';
import { ruleChoice } from '../../src/record/util/rule-choice.util.ts';

import { recorded } from './constant/recorded.constant.ts';
import { seasonFixture } from './constant/season-fixture.constant.ts';
import { MenuTestLayer } from './layer/menu-test.layer.ts';
import { adminNumbered } from './util/admin-numbered.util.ts';
import { conversation } from './util/conversation.util.ts';
import { listGame } from './util/list-game.util.ts';
import { postedNight } from './util/posted-night.util.ts';

type Step = readonly ['type' | 'op' | 'pin', string];

const steps: readonly Step[] = [
    ['type', '/start'],
    ['type', '/language'],
    ['type', '/menu'],
    ['type', '/newgame'],
    ['op', 'a'],
    ['op', 'p+'],
    ['op', 't'],
    ['op', 'b'],
    ['op', 'v'],
    ['op', 'vl'],
    ['op', 'b'],
    ['op', 'b'],
    ['op', 'd'],
    ['op', 'b'],
    ['op', 'pz'],
    ['op', 'b'],
    ['op', 'au'],
    ['op', 'au'],
    ['op', 'ad'],
    ['op', 'b'],
    ['op', 'm'],
    ['op', 'ds'],
    ['op', 'vn'],
    ['type', 'Riverside Court West'],
    ['pin', ''],
    ['type', '17:00'],
    ['op', 'ps'],
    ['op', 'ok'],
    ['op', 't'],
    ['op', 'ts'],
    ['op', 'g'],
    ['op', 'x'],
    ['op', 'xr'],
    ['op', 'g'],
    ['op', 'z'],
    ['op', 'zi'],
    ['op', 'zm'],
    ['op', 'g'],
    ['type', '/games'],
    ['op', 'ga'],
    ['type', '/newgame'],
    ['op', 'ok'],
    ['op', 'd'],
    ['op', 'ok']
];

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const overflowing = () =>
        recorder.calls.flatMap(call => {
            const rows = recorded.keyboardOf(call.payload.reply_markup);

            return rows.flatMap(row =>
                row.filter(button => labelWidth(button.text) > buttonBudget(row.length)).map(button => `${button.text} (${row.length})`)
            );
        });

    return { recorder, overflowing };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('button widths on a 390 px phone', it => {
    it.effect('shows every rule and checked choice in full in all three languages', () =>
        Effect.sync(() => {
            const errors: string[] = [];
            const rules = {
                duration: 600,
                minutes: 7,
                goalLimit: 2,
                winRule: WinRuleEnum.WINNER_STAYS,
                drawRule: DrawRuleEnum.PLAYERS_DECIDE
            };
            expect(ruleChoice.label({ locale: LocaleEnum.EN, rules, teamCount: 0, fields: 1, kind: 'd' })).toBe(
                '🤝 Draw: rock, paper, scissors'
            );
            for (const locale of Object.values(LocaleEnum)) {
                for (const kind of ['l', 'm', 'g', 'w', 'd']) {
                    const base = {
                        locale,
                        when: 'Пт 27.11 · 19:00–20:30',
                        teamCount: 0,
                        fields: 1,
                        notice: null,
                        back: [],
                        data: (key: string) => key
                    };
                    const choice = ruleChoice.choices({ ...base, kind, rules });
                    for (const { patch, text } of choice?.options ?? []) {
                        const input = { ...base, rules: { ...rules, ...patch } };
                        const rows = rulesScreen({ ...input, kind: '' }).keyboard;
                        const options = rulesScreen({ ...input, kind }).keyboard;
                        expect(options.flat().map(button => button.text)).toContain(`✓ ${text}`);
                        const clipped = [...rows, ...options].flatMap(row =>
                            row.filter(button => button.text.includes('…') || labelWidth(button.text) > buttonBudget(row.length))
                        );
                        errors.push(...clipped.map(button => button.text));
                    }
                }
            }
            expect([...new Set(errors)]).toEqual([]);
        })
    );

    it.effect('fits match, score, undo and correction buttons in every language on one and two pitches', () =>
        record(function* ({ recorder, overflowing }) {
            const accounts = yield* TelegramAccountService;
            for (const [index, locale] of Object.values(LocaleEnum).entries()) {
                for (const teams of [2, 3, 6]) {
                    const { group, playerNumbered } = yield* postedNight(recorder, `record-width-${locale}-${teams}`, {
                        adminId: 1560 + index * 10 + teams,
                        teams,
                        fieldsPlanned: teams === 6 ? 2 : 1,
                        groupLocale: locale
                    });
                    const player = playerNumbered(0);
                    const other = playerNumbered(1);
                    yield* accounts.chooseLanguage(BigInt(player), locale);
                    yield* accounts.chooseLanguage(BigInt(other), locale);
                    expect(group.post().text).toContain(recordText(locale, teams === 2 ? 'whoWon' : 'best'));
                    yield* group.tap(player, recordText(locale, 'myGoals'));
                    yield* group.tapCard(player, '2');
                    if (teams === 2) {
                        yield* group.tap(player, recordText(locale, 'score'));
                        yield* group.tapCard(player, '2');
                        yield* group.tapCard(player, '1');
                        yield* group.tap(player, recordText(locale, 'editScore'));
                        continue;
                    }
                    if (teams === 6) {
                        yield* group.tap(player, '🟠');
                        expect(group.post().buttons.some(button => button.text.startsWith('✓'))).toBe(true);
                    }
                    const match = recordText(locale, 'match');
                    yield* group.tap(player, match);
                    yield* group.tapCard(player, '🔴');
                    expect(group.toast()).toBe(recordText(locale, 'saved'));
                    expect(group.card().buttons.map(button => button.text)).toContain(
                        recordText(locale, 'withdraw', { change: '🔴 – 🔵' })
                    );
                    yield* group.tapCard(player, recordText(locale, teams === 6 ? 'score' : 'scoreOf', { number: 2 }));
                    if (teams === 6 && group.card().text === recordText(locale, 'whichField')) {
                        yield* group.tapCard(player, recordText(locale, 'field', { field: 2 }));
                    }
                    expect(group.card().buttons.some(button => button.text.includes('2:1'))).toBe(true);
                    yield* group.tapCard(player, '2:1');
                    yield* group.tapCard(player, '🗑');
                    if (teams === 6) {
                        yield* group.tapCard(player, recordText(locale, 'field', { field: 1 }));
                    }
                    yield* group.tapCard(player, '🗑');
                    yield* group.tap(other, match);
                    yield* group.tapCard(other, '↶');
                    yield* group.tap(player, recordText(locale, 'reviewRemoval', { number: 2 }));
                    expect(group.card().buttons.map(button => button.text)).toContain(recordText(locale, 'keep'));
                    if (teams === 6) {
                        yield* group.tap(player, match);
                        yield* group.tapCard(player, '1 🤝');
                        expect(group.card().buttons.some(button => button.text.includes(recordText(locale, 'score')))).toBe(true);
                    }
                }
            }
            expect([...new Set(overflowing())]).toEqual([]);
        })
    );

    it.effect('fits the group language in the language of each reader', () =>
        record(function* ({ recorder, overflowing }) {
            for (const [id, locale, label] of [
                [1521, 'uk', '🌐 Мова всіх груп: українська'],
                [1522, 'en', '🌐 All groups: Ukrainian'],
                [1523, 'de', '🌐 Alle Gruppen: Ukrainisch']
            ] as const) {
                yield* seasonFixture.seedSeason(`width-group-${locale}`, { adminId: id, groupChatId: -id });
                const admin = conversation(recorder, id, locale);
                yield* admin.type('/menu');
                yield* admin.tap('👥');
                yield* admin.tap('Games');
                expect(admin.labels().flat()).toContain(label);
            }
            expect(overflowing()).toEqual([]);
        })
    );
    it.effect('fits the existing-game and queue promotion actions in all three languages', () =>
        record(function* ({ recorder, overflowing }) {
            const sessions = yield* SessionService;
            for (const [index, locale] of Object.values(LocaleEnum).entries()) {
                const adminId = 1490 + index;
                const { communityId, north } = yield* seasonFixture.seedSeason(`width-existing-${locale}`, {
                    adminId,
                    groupChatId: -adminId
                });
                yield* sessions.create({
                    communityId,
                    timezone: 'Europe/Vienna',
                    localDate: '2026-11-27',
                    localTime: '19:00',
                    venueId: north,
                    capacityMax: 22,
                    title: null,
                    actorPersonId: null
                });
                const admin = conversation(recorder, adminId, locale);
                yield* admin.type('/newgame');
                expect(admin.labels().flat()).toContain({ uk: '🛠 З нуля', en: '🛠 Start fresh', de: '🛠 Von vorn' }[locale]);
                expect(admin.labels().flat()).not.toContain('+1');
                const id = adminId + 10;
                const { vote } = yield* listGame(recorder, id, 2);
                yield* vote(1, 'A');
                yield* vote(2, 'B');
                yield* vote(3, 'C');
                const change = conversation(recorder, id, locale);
                yield* change.tap('👥 Ліміт');
                yield* change.type('22');
                expect(change.labels().flat()).toContain({ uk: 'Так, до 22 місць', en: 'Yes, 22 spots', de: 'Ja, max. 22 Plätze' }[locale]);
            }
            expect(overflowing()).toEqual([]);
        })
    );
    it.effect('keeps every button within its row width in Ukrainian, English and German, with long names', () =>
        record(function* ({ recorder, overflowing }) {
            const db = yield* DbService;

            for (const [locale, id, chat] of [
                ['uk', 1301, -13_001],
                ['en', 1302, -13_002],
                ['de', 1303, -13_003]
            ] as const) {
                const { communityId, north, park } = yield* seasonFixture.seedSeason(`width-${locale}`, { groupChatId: chat, adminId: id });
                yield* db.update(venue).set({ name: 'Sportpark Nordbahnhof' }).where(eq(venue.id, north));
                yield* db.update(venue).set({ name: 'Riverside Stadium Nord' }).where(eq(venue.id, park));
                yield* seasonFixture.seedSecondGroup(communityId, { main: chat, second: chat - 50, venueId: park });
                const admin = conversation(recorder, adminNumbered(id, locale));

                for (const [kind, value] of steps) {
                    const buttons = admin.screen().buttons.flat();
                    const data = buttons.map(button => button.callback_data ?? '').find(entry => entry.split(':').includes(value));

                    if (kind === 'type') {
                        yield* admin.type(value);
                    } else if (kind === 'pin') {
                        yield* admin.location(48.2, 16.4);
                    } else if (isDefined(data)) {
                        yield* admin.press(data);
                    }
                }
            }

            const actions = recorder.calls.flatMap(call => recorded.keyboardOf(call.payload.reply_markup).flat());
            expect(actions.filter(button => button.callback_data?.startsWith('c:zm:'))).toHaveLength(3);
            expect(recorder.calls.filter(call => isDefined(call.payload.reply_markup)).length).toBeGreaterThan(60);
            expect(overflowing()).toEqual([]);
        })
    );
});
