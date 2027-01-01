import { layer, expect } from '@effect/vitest';
import { SessionStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { TeamPreferenceService } from '@rondo/core';
import { DbService, session, team } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Predicate from 'effect/Predicate';

import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { buttonData } from '../@generic/util/button-data.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { draftTeams } from '../@generic/util/draft-teams.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { openOverview } from '../@generic/util/open-overview.util.ts';
import { playerData } from '../@generic/util/player-data.util.ts';
import { teamLabels } from '../@generic/util/team-labels.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';
import { titleData } from '../@generic/util/title-data.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('team editor', it => {
    it.effect('rebuilds only untouched automatic teams when the card changes the number of pitches', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('teams-pitches', { groupChatId: -3094, adminId: 394, players: 20 });
            const admin = conversation(recorder, 394);
            const toggle = Effect.fn('test.togglePitches')(function* () {
                yield* admin.type('/games');
                yield* admin.tap(admin.labels().flat().includes('✓ 1 поле') ? '2 поля' : '1 поле');
                yield* openEditor(admin);
                return yield* draftTeams(sessionId);
            });
            yield* openEditor(admin);
            const initial = yield* draftTeams(sessionId);
            expect(initial.teams).toHaveLength(3);
            const expanded = yield* toggle();
            expect(expanded.teams).toHaveLength(4);
            yield* admin.press(playerData(admin.screen(), requiredId(expanded.teams[0]?.[0])));
            yield* admin.tap('🔒 Не чіпати');
            const edited = yield* draftTeams(sessionId);
            const reduced = yield* toggle();
            expect(reduced.teams).toEqual(edited.teams);
            expect(reduced.row.state.locks).toEqual(edited.row.state.locks);
        })
    );

    it.effect('keeps already published teams when a second pitch is booked', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('teams-published-pitches', { groupChatId: -3095, adminId: 395, players: 20 });
            const admin = conversation(recorder, 395);
            yield* openEditor(admin);
            const before = yield* draftTeams(sessionId);
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('✅ Надіслати');
            yield* admin.type('/games');
            yield* admin.tap('2 поля');
            yield* openEditor(admin);
            const after = yield* draftTeams(sessionId);
            expect(after.row.publishedAt).not.toBeNull();
            expect(after.teams).toEqual(before.teams);
        })
    );

    it.effect('swaps with two taps, moves to a title, deselects, locks and shuffles the rest, undoes and marks a keeper', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('teams-taps', { groupChatId: -3001, adminId: 301, players: 14, keepers: 2 });
            const admin = conversation(recorder, 301);
            yield* openEditor(admin);
            const start = yield* draftTeams(sessionId);
            expect(admin.labels().slice(-5, -3)).toEqual([['➕ Хтось прийшов'], ['🔀 Перемішати']]);
            const first = requiredId(start.teams[0]?.[2]);
            const second = requiredId(start.teams[1]?.[2]);
            yield* admin.press(playerData(admin.screen(), first));
            const selected = admin.screen();
            yield* admin.press(playerData(admin.screen(), second));
            const swapped = yield* draftTeams(sessionId);
            expect(admin.screen().text.split('\n')).toContain(`${first} ↔ ${second}`);
            expect(admin.labels().slice(-5, -3)).toEqual([['➕Хтось прийшов', '↩️ Скасувати'], ['🔀 Перемішати']]);
            expect(admin.screen().text).not.toContain('👆');
            yield* admin.press(playerData(admin.screen(), first));
            yield* admin.press(titleData(admin.screen(), 0));
            const moved = yield* draftTeams(sessionId);
            yield* admin.press(playerData(admin.screen(), second));
            yield* admin.press(buttonData(admin.screen(), '✖️ Скасувати вибір'));
            const deselected = admin.screen();
            const locked = requiredId(swapped.teams[0]?.[0]);
            yield* admin.press(playerData(admin.screen(), locked));
            yield* admin.press(buttonData(admin.screen(), '🔒 Не чіпати'));
            const lockedScreen = admin.screen();
            yield* admin.press(buttonData(admin.screen(), '🔀 Мішати решту'));
            const shuffled = yield* draftTeams(sessionId);
            yield* admin.press(buttonData(admin.screen(), '↩️ Скасувати'));
            const undone = yield* draftTeams(sessionId);
            const keeper = requiredId(undone.teams[1]?.[3]);
            yield* admin.press(playerData(admin.screen(), keeper));
            yield* admin.press(buttonData(admin.screen(), '🧤 Воротар'));
            const marked = admin.screen();

            expect(teamLabels(selected).slice(-5)).toEqual([
                ['🧤 Воротар', '🔒 Не чіпати'],
                ['🚫 Не грає'],
                [`➕ ${first} +1`, '✍️ Імʼя гостя'],
                ['🎽 Колір: Авто'],
                ['✖️ Скасувати вибір']
            ]);
            expect(teamLabels(selected)[0]).toEqual(['🔴 Червоні · 7', '➡️ Сині · 7']);
            expect(selected.text).toContain(`Вибрано: <b>${first}</b> (Червоні)`);
            expect(
                teamLabels(lockedScreen)
                    .flat()
                    .some(label => label.startsWith('🔒') && label.endsWith(locked))
            ).toBe(true);
            expect(teamLabels(lockedScreen).flat()).toContain('🔀 Мішати решту');
            expect(swapped.teams[0]).toContain(second);
            expect(swapped.teams[1]).toContain(first);
            expect(moved.teams.map(members => members.length)).toEqual([8, 6]);
            expect(deselected.text).toContain('👆 Торкнись двох, щоб поміняти');
            expect(shuffled.teams[0]).toContain(locked);
            expect(shuffled.teams.map(members => members.length)).toEqual([7, 7]);
            expect(undone.teams).toEqual(moved.teams);
            expect(marked.buttons.flat().some(button => button.text === `🧤 ${keeper}`)).toBe(true);
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect(
        'picks colours in the settings or on a title, swaps them with the other team, undoes it and shows four teams two at a time',
        () =>
            recordTelegram(function* ({ recorder }) {
                const { sessionId } = yield* teamsGame('teams-colours', { groupChatId: -3002, adminId: 302, players: 26, keepers: 4 });
                const admin = conversation(recorder, 302, 'en');
                yield* openEditor(admin);
                const four = admin.screen();
                yield* admin.press(buttonData(four, '⚙️ Strength, colours, teams'));
                const settings = admin.screen();
                yield* admin.press(buttonData(settings, '🎨 🔵 Blue'));
                const palette = admin.screen();
                yield* admin.press(buttonData(palette, '🔴 Red'));
                const { row } = yield* draftTeams(sessionId);
                yield* admin.press(titleData(admin.screen(), 0));
                const fromTitle = admin.screen();
                yield* admin.press(buttonData(fromTitle, '🔵 Blue ✓'));
                const same = yield* draftTeams(sessionId);
                yield* admin.press(titleData(admin.screen(), 0));
                yield* admin.press(buttonData(admin.screen(), '🔴 Red'));
                const back = yield* draftTeams(sessionId);
                yield* admin.press(buttonData(admin.screen(), '↩️ Undo'));
                const undone = yield* draftTeams(sessionId);
                yield* admin.press(buttonData(admin.screen(), 'Next ▶'));
                const second = admin.screen();

                expect(teamLabels(four)[0]).toEqual(['🔴 Red · 7', '🔵 Blue · 7']);
                expect(teamLabels(four)[1]).toHaveLength(2);
                expect(teamLabels(four).flat()).toContain('🟢🟡 Next ▶');
                expect(palette.text).toContain('🎨 Colour for 🔵 Blue:');
                expect(teamLabels(palette)).toEqual([
                    ['🔴 Red'],
                    ['🔵 Blue ✓'],
                    ['🟢 Green'],
                    ['🟡 Yellow'],
                    ['⚪ White'],
                    ['🟠 Orange'],
                    ['⬅️ Teams']
                ]);
                expect(fromTitle.text).toContain('🎨 Colour for 🔵 Blue:');
                expect(same.row.version).toBe(row.version);
                expect(back.row.state.colours.slice(0, 2)).toEqual(['red', 'blue']);
                expect(back.row.state.teams).toEqual(row.state.teams);
                expect(undone.row.state.colours).toEqual(row.state.colours);
                expect(row.state.colours.slice(0, 2)).toEqual(['blue', 'red']);
                expect(teamLabels(second)[0]).toEqual(['🟢 Green · 6', '🟡 Yellow · 6']);
                expect(teamLabels(second).flat()).toContain('🔵🔴 Next ▶');
                expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
            })
    );

    it.effect('fixes the home colour of a player or returns it to automatic, shows it only here and follows it when shuffling', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, people } = yield* teamsGame('teams-home-colour', { groupChatId: -3008, adminId: 309, players: 14 });
            const admin = conversation(recorder, 309);
            yield* openEditor(admin);
            const { row, teams } = yield* draftTeams(sessionId);
            const name = teams[0]?.[0] ?? '';
            yield* admin.press(playerData(admin.screen(), name));
            yield* admin.tap('🎽 Колір: Авто');
            const list = admin.screen();
            yield* admin.tap('🔵 Сині');
            const fixed = admin.screen();
            yield* admin.press(buttonData(admin.screen(), '✖️ Скасувати вибір'));
            yield* admin.tap('🔀 Перемішати');
            const shuffled = yield* draftTeams(sessionId);
            yield* admin.press(buttonData(admin.screen(), '⬅️ Назад'));
            const post = admin.screen().text;
            yield* openEditor(admin);
            yield* admin.press(playerData(admin.screen(), name));
            yield* admin.tap('🎽 Колір: Сині');
            const chosen = admin.screen();
            yield* admin.tap('Авто');
            const again = admin.screen();
            yield* admin.press(buttonData(admin.screen(), '➕'));
            yield* admin.press(playerData(admin.screen(), `${name} +1`));
            const guest = admin.screen();

            expect(people).toContain(row.state.teams[0]?.[0]);
            expect(teamLabels(list)).toEqual([
                ['🔴 Червоні'],
                ['🔵 Сині'],
                ['🟢 Зелені'],
                ['🟡 Жовті'],
                ['⚪ Білі'],
                ['🟠 Помаранчеві'],
                ['Авто ✓'],
                ['⬅️ Назад']
            ]);
            expect(teamLabels(fixed).flat()).toContain('🎽 Колір: Сині');
            expect(fixed.text).toContain(`Вибрано: <b>${name}</b>`);
            expect(shuffled.row.state.colours).toEqual(['red', 'blue']);
            expect(shuffled.teams[1]).toContain(name);
            expect(post).not.toContain('🎽');
            expect(teamLabels(chosen)[1]).toEqual(['🔵 Сині ✓']);
            expect(teamLabels(chosen)[6]).toEqual(['Авто']);
            expect(teamLabels(again).flat()).toContain('🎽 Колір: Авто');
            expect(teamLabels(guest).flat()).toContain('🚫 Не грає');
            expect(teamLabels(guest).flat().join(' ')).not.toContain('🎽');
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('offers one tap to even out sizes two apart, ignores a double tap and tells a second admin the teams changed', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId, communityId } = yield* teamsGame('teams-two-admins', { groupChatId: -3003, adminId: 303, players: 12 });
            yield* seasonFixture.grantOrganizer(communityId, 304);
            const admin = conversation(recorder, 303);
            const other = conversation(recorder, 304, 'en');
            yield* openEditor(admin);
            yield* openEditor(other);
            const start = yield* draftTeams(sessionId);
            const mover = requiredId(start.teams[0]?.[1]);
            yield* admin.press(playerData(admin.screen(), mover));
            const moveTap = titleData(admin.screen(), 1);
            yield* admin.press(moveTap);
            const moved = yield* draftTeams(sessionId);
            const uneven = admin.screen();
            yield* admin.press(moveTap);
            const twice = yield* draftTeams(sessionId);
            yield* other.press(playerData(other.screen(), requiredId(start.teams[1]?.[0])));
            const told = other.screen();
            const toasts = recorder.calls
                .filter(call => call.method === 'answerCallbackQuery')
                .map(call => (Predicate.isString(call.payload.text) ? call.payload.text : ''));
            yield* admin.press(buttonData(uneven, '⚖️ Вирівняти:'));
            const evened = yield* draftTeams(sessionId);

            expect(moved.teams.map(members => members.length)).toEqual([5, 7]);
            expect(uneven.text).toMatch(/⚠️ \S+ \d+, \S+ \d+\./u);
            expect(twice.row.version).toBe(moved.row.version);
            expect(told.text).toContain('🔄 Another admin changed the teams');
            expect(toasts.at(-1)).toBe('');
            expect(evened.teams.map(members => members.length)).toEqual([6, 6]);
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect(
        'offers once, quietly, to mark the strong after three games without levels and keeps quiet for 30 days after «Не зараз»',
        () =>
            recordTelegram(function* ({ recorder }) {
                const teamPreferenceService = yield* TeamPreferenceService;
                const db = yield* DbService;
                const withTeams = Effect.fn('test.withTeams')(function* (
                    communityId: typeof session.$inferSelect.communityId,
                    games: number
                ) {
                    const played = yield* db
                        .select({ id: session.id })
                        .from(session)
                        .where(and(eq(session.communityId, communityId), eq(session.status, SessionStatusEnum.PLAYED)))
                        .limit(games);

                    for (const game of played) {
                        yield* db.insert(team).values({ sessionId: game.id, ordinal: 1 });
                    }
                });
                const due = yield* teamsGame('teams-nudge', { groupChatId: -3004, adminId: 305, players: 10 });
                const early = yield* teamsGame('teams-nudge-two', { groupChatId: -3005, adminId: 306, players: 10 });
                const levelled = yield* teamsGame('teams-nudge-levels', { groupChatId: -3006, adminId: 307, players: 10 });
                yield* withTeams(due.communityId, 3);
                yield* withTeams(early.communityId, 2);
                yield* withTeams(levelled.communityId, 3);
                yield* teamPreferenceService.setSeedRating({
                    communityId: levelled.communityId,
                    personId: requiredId(levelled.people[0]),
                    tier: 'strong',
                    actorPersonId: null
                });
                const admin = conversation(recorder, 305);
                yield* openOverview(admin);
                const offered = admin.screen();
                yield* admin.tap('Не зараз');
                const dismissed = admin.screen();
                yield* openOverview(admin);
                const again = admin.screen();
                const second = conversation(recorder, 306, 'en');
                yield* openOverview(second);
                const third = conversation(recorder, 307);
                yield* openOverview(third);

                expect(offered.text).toContain('💡 Хочеш рівніші команди? Познач сильних, це один дотик.');
                expect(teamLabels(offered)).toContainEqual(['⚙️ Позначити сильних']);
                expect(teamLabels(offered)).toContainEqual(['Не зараз']);
                expect(dismissed.text).not.toContain('💡 Хочеш');
                expect(again.text).not.toContain('💡 Хочеш');
                expect(second.screen().text).not.toContain('Want closer games');
                expect(third.screen().text).not.toContain('Хочеш');
            })
    );

    it.effect('says plainly when the keepers are no longer spread over the teams', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('teams-keepers', { groupChatId: -3007, adminId: 308, players: 12, keepers: 2 });
            const admin = conversation(recorder, 308);
            yield* openEditor(admin);
            const { row, teams } = yield* draftTeams(sessionId);
            const keeperTeams = row.state.keepers.map(personId => row.state.teams.findIndex(members => members.includes(personId)));
            const moving =
                teams[keeperTeams[1] ?? 0]?.[row.state.teams[keeperTeams[1] ?? 0]?.indexOf(requiredId(row.state.keepers[1])) ?? 0] ?? '';
            yield* admin.press(playerData(admin.screen(), moving));
            yield* admin.press(titleData(admin.screen(), keeperTeams[0] ?? 0));

            expect(keeperTeams.toSorted((left, right) => left - right)).toEqual([0, 1]);
            expect(admin.screen().text).toMatch(/⚠️ Обидва воротарі в \S+\./u);
        })
    );
});
