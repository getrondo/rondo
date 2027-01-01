import { layer, expect } from '@effect/vitest';
import { DbService, person, telegramChat } from '@rondo/db';
import { recordingTest, makeRecorder } from '@rondo/telegram/testing';
import { inArray, eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { buttonBudget } from '../../src/@generic/util/button-budget.util.ts';
import { labelWidth } from '../../src/@generic/util/label-width.util.ts';
import { runTeamsTick } from '../../src/update/task/run-teams-tick.task.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { buttonData } from '../@generic/util/button-data.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';
import { titleData } from '../@generic/util/title-data.util.ts';

const ButtonRowsSchema = Schema.Struct({ inline_keyboard: Schema.Array(Schema.Array(Schema.Struct({ text: Schema.String }))) });

const decodeRows = Schema.decodeUnknownOption(ButtonRowsSchema);

const rowsOf = (markup: unknown) => Option.match(decodeRows(markup), { onNone: () => [], onSome: value => value.inline_keyboard });

type Shown = ReturnType<ReturnType<typeof conversation>['screen']>;

const gridButton = (shown: Shown, row: number, column: number): string => shown.buttons[row]?.[column]?.callback_data ?? '';

const firstButton = (shown: Shown): string => shown.buttons[0]?.[0]?.callback_data ?? '';

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const overflowing = () =>
        recorder.calls.flatMap(call =>
            rowsOf(call.payload.reply_markup).flatMap(row =>
                row.filter(button => labelWidth(button.text) > buttonBudget(row.length)).map(button => `${button.text} (${row.length})`)
            )
        );
    const walkTeams = Effect.fn('test.walkTeams')(function* (locale: 'uk' | 'en' | 'de', id: number) {
        const db = yield* DbService;
        const toEditor = { uk: '⬅️ До складів', en: '⬅️ Teams', de: '⬅️ Zu den Teams' }[locale];
        const { people } = yield* teamsGame(`teams-width-${locale}`, { groupChatId: -3900 - id, adminId: id, players: 26, keepers: 4 });
        yield* db.update(person).set({ displayName: 'Volodymyr-Oleksandr Long' }).where(inArray(person.id, people));
        yield* db
            .update(telegramChat)
            .set({ title: 'A very long group name for football friends' })
            .where(eq(telegramChat.chatId, BigInt(-3900 - id)));
        yield* testClock.setNow(Date.parse('2026-11-27T17:00:00Z'));
        yield* runTeamsTick(DateTime.toDate(DateTime.makeUnsafe('2026-11-27T17:00:00Z')));
        const admin = conversation(recorder, adminNumbered(id, locale));
        const word = (uk: string, en: string, de: string) => ({ uk, en, de })[locale];
        yield* openEditor(admin);
        const initial = admin.screen().text;
        yield* admin.press(gridButton(admin.screen(), 2, 0));
        yield* admin.press(titleData(admin.screen(), 1));
        yield* admin.press(buttonData(admin.screen(), word('Далі ▶', 'Next ▶', 'Weiter ▶')));
        yield* admin.press(gridButton(admin.screen(), 1, 0));
        yield* admin.press(buttonData(admin.screen(), '➕'));
        yield* admin.press(firstButton(admin.screen()));
        yield* admin.press(
            buttonData(admin.screen(), word('⚙️ Сила, кольори, команди', '⚙️ Strength, colours, teams', '⚙️ Stärke, Farben, Teams'))
        );
        yield* admin.press(buttonData(admin.screen(), '🎨'));
        yield* admin.tap(toEditor);
        yield* admin.press(gridButton(admin.screen(), 1, 0));
        yield* admin.press(buttonData(admin.screen(), '🎽'));
        yield* admin.tap(word('🟠 Помаранчеві', '🟠 Orange', '🟠 Orange'));
        yield* admin.press(buttonData(admin.screen(), word('✖️ Скасувати вибір', '✖️ Deselect', '✖️ Abwählen')));
        yield* admin.press(buttonData(admin.screen(), word('Хтось прийшов', '➕ Add player', '➕ Spieler dazu')));
        yield* admin.tap(toEditor);
        yield* testClock.setNow(testClock.kickOff);
        const before = admin.labels();
        yield* admin.press(gridButton(admin.screen(), 1, 1));
        const selected = admin.labels();
        yield* admin.press(buttonData(admin.screen(), word('🗑 Прибрати з гри', '🗑 Remove from game', '🗑 Aus dem Spiel nehmen')));
        yield* admin.tap(toEditor);
        yield* admin.press(buttonData(admin.screen(), word('⬅️ Назад', '⬅️ Back', '⬅️ Zurück')));
        yield* admin.press(buttonData(admin.screen(), '✅'));
        return { before, selected, initial };
    });
    const labels = () => recorder.calls.flatMap(call => rowsOf(call.payload.reply_markup).flatMap(row => row.map(button => button.text)));

    return { recorder, overflowing, walkTeams, labels };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('team buttons on a 390 px phone', it => {
    it.effect('keeps every team button within its row width in Ukrainian, English and German, with long names', () =>
        record(function* ({ walkTeams, overflowing, labels }) {
            for (const [locale, id] of [
                ['uk', 391],
                ['en', 392],
                ['de', 393]
            ] as const) {
                const { before, selected, initial } = yield* walkTeams(locale, id);
                expect(initial).toContain('A very long group name for football friends');
                expect(before.at(-7)?.[0]).toMatch(/(Далі|Next|Weiter) ▶$/u);
                expect(before.at(-6)?.[0]).toMatch(/^➕/u);
                expect(before.at(-6)?.[1]).toMatch(/^↩/u);
                expect(before.at(-5)?.[0]).toMatch(/^🔀/u);
                expect(selected.at(-7)).toEqual(before.at(-7));
                expect(selected.at(-6)?.[0]).toMatch(/^🚫/u);
            }

            expect(overflowing()).toEqual([]);
            expect(labels()).toContainEqual(expect.stringMatching(/^▶ .*… L\.$/u));
            expect(labels()).toEqual(
                expect.arrayContaining([
                    '✍️ Імʼя гостя',
                    '✍️ Guest name',
                    '✍️ Gastname',
                    '🚫 Не прийшов',
                    '🚫 No-show',
                    '🚫 Fehlt',
                    '🗑 Прибрати з гри',
                    '🗑 Remove from game',
                    '🗑 Aus dem Spiel nehmen',
                    '⏳ Додати в чергу',
                    '⏳ Add to waitlist',
                    '⏳ Auf die Warteliste',
                    expect.stringContaining('✅ Надіслати 4 команди в «A very'),
                    expect.stringContaining('✅ Send 4 teams to “A very'),
                    expect.stringContaining('✅ 4 Teams an „A very')
                ])
            );
        })
    );
});
