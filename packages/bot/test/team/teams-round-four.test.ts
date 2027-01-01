import { layer, expect } from '@effect/vitest';
import { RecordSourceEnum, SessionStatusEnum } from '@rondo/contracts';
import { TeamDraftService, swapPlayers } from '@rondo/core';
import { requireStored, DbService, session, attendance, signup, AttendanceOutcomeEnum } from '@rondo/db';
import { recordTelegram, interruptSend, refusal } from '@rondo/telegram/testing';
import { eq, and } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { teamsCallback } from '../../src/@generic/util/teams-callback.util.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { buttonData } from '../@generic/util/button-data.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { draftTeams } from '../@generic/util/draft-teams.util.ts';
import { guestSignups } from '../@generic/util/guest-signups.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { pasteWithStranger } from '../@generic/util/paste-with-stranger.util.ts';
import { playerData } from '../@generic/util/player-data.util.ts';
import { teamLabels } from '../@generic/util/team-labels.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';
import { titleData } from '../@generic/util/title-data.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('team screens after the fourth council round', it => {
    it.effect('applies nothing from a paste answer when the teams changed meanwhile and asks for the list again', () =>
        recordTelegram(function* ({ recorder }) {
            const teamDraftService = yield* TeamDraftService;

            const { sessionId } = yield* teamsGame('round-four-paste', { groupChatId: -4101, adminId: 411, players: 10 });
            const admin = conversation(recorder, 411);
            const add = yield* pasteWithStranger(admin);
            const { row, teams } = yield* draftTeams(sessionId);
            const first = yield* requireStored(row.state.teams[0]?.[0]);
            const second = yield* requireStored(row.state.teams[1]?.[0]);
            yield* teamDraftService.change({ sessionId, version: row.version, key: 'other', actorPersonId: null }, state =>
                Effect.succeed(swapPlayers(state, first, second))
            );
            yield* admin.press(add);

            expect(teams.flat()).toHaveLength(10);
            expect(yield* guestSignups(sessionId)).toEqual([]);
            expect(admin.screen().text).toContain('🔄 Поки ти відповідав, склади змінилися — встав список ще раз.');
        })
    );

    it.effect('marks and unmarks a no-show of a played game without touching the sign-up', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId, people } = yield* teamsGame('round-four-played', { groupChatId: -4102, adminId: 412, players: 8 });
            const admin = conversation(recorder, 412);
            yield* openEditor(admin);
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
            yield* testClock.setNow(Date.parse('2026-11-27T21:00:00Z'));
            const absent = yield* requireStored(people[1]);
            yield* db
                .insert(attendance)
                .values({ sessionId, personId: absent, outcome: AttendanceOutcomeEnum.ATTENDED, source: RecordSourceEnum.BOT });
            const mark = Effect.gen(function* () {
                const { row } = yield* draftTeams(sessionId);
                yield* admin.press(teamsCallback.build({ sessionId, version: row.version, page: 0 }, 'e'));
                yield* admin.press(playerData(admin.screen(), 'Bohdan'));
                const asked = teamLabels(admin.screen()).flat();
                const tap = admin.press(buttonData(admin.screen(), asked.includes('🚫 Не прийшов') ? '🚫 Не прийшов' : '↩️ Все ж прийшов'));
                yield* interruptSend(tap, 'editMessageText');
                yield* tap;
                expect((yield* draftTeams(sessionId)).row.version).toBe(row.version + 1);

                return asked;
            });
            const marked = yield* mark;
            const missed = yield* db
                .select()
                .from(attendance)
                .where(and(eq(attendance.sessionId, sessionId), eq(attendance.personId, absent)));
            const unmarked = yield* mark;
            const back = yield* db
                .select()
                .from(attendance)
                .where(and(eq(attendance.sessionId, sessionId), eq(attendance.personId, absent)));
            const [seat] = yield* db
                .select()
                .from(signup)
                .where(and(eq(signup.sessionId, sessionId), eq(signup.personId, absent)));

            expect(marked).toContain('🚫 Не прийшов');
            expect(marked).not.toContain('🚫 Не грає');
            expect(missed.map(row => [row.outcome, row.source])).toEqual([['no_show', 'manual']]);
            expect(unmarked).toContain('↩️ Все ж прийшов');
            expect(back.map(row => [row.outcome, row.source])).toEqual([['attended', 'bot']]);
            yield* admin.tap('↩️ Скасувати');
            const [undone] = yield* db.select().from(attendance).where(eq(attendance.sessionId, sessionId));
            expect(undone?.outcome).toBe('no_show');
            expect(seat?.status).toBe('in');
            expect((yield* draftTeams(sessionId)).teams.flat()).toContain('Bohdan');
        })
    );

    it.effect('adds typed guests once when Telegram retries after the editor was refused', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('round-four-guest-retry', { groupChatId: -4105, adminId: 415, players: 10 });
            const admin = conversation(recorder, 415);
            yield* openEditor(admin);
            const typed = admin.type('Bohdan +2');
            recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden', { error_code: 403 }));
            const failure = yield* Effect.flip(typed).pipe(Effect.ensuring(Effect.sync(() => recorder.failures.delete('sendMessage'))));
            const before = yield* draftTeams(sessionId);
            yield* typed;

            expect(failure._tag).toBe('TelegramApiError');
            expect(before.teams.flat()).toEqual(expect.arrayContaining(['Bohdan +1', 'Bohdan +2']));
            expect(yield* guestSignups(sessionId)).toHaveLength(2);
            expect((yield* draftTeams(sessionId)).row.version).toBe(before.row.version);
        })
    );

    it.effect('offers the queued guests too when their host is removed', () =>
        recordTelegram(function* ({ recorder }) {
            yield* teamsGame('round-four-host', { groupChatId: -4103, adminId: 413, players: 22 });
            const admin = conversation(recorder, 413);
            yield* openEditor(admin);
            yield* admin.type('Lev +2');
            yield* admin.press(playerData(admin.screen(), 'Lev'));
            yield* admin.press(buttonData(admin.screen(), '🚫 Не грає'));

            expect(teamLabels(admin.screen()).flat()).toContain('🗑 Разом з гостями (2)');
        })
    );

    it.effect('moves a selected player to a team on the other page', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('round-four-pages', { groupChatId: -4104, adminId: 414, players: 26 });
            const admin = conversation(recorder, 414);
            yield* openEditor(admin);
            const { teams } = yield* draftTeams(sessionId);
            const mover = teams[0]?.[1] ?? '';
            const pager = admin.labels().findIndex(row => row.includes('🟢🟡 Далі ▶'));
            expect(pager).toBeGreaterThan(0);
            yield* admin.press(playerData(admin.screen(), mover));
            expect(admin.labels()[pager]).toEqual(['🟢🟡 Далі ▶']);
            expect(admin.labels().at(-1)).toEqual(['✖️ Скасувати вибір']);
            yield* admin.press(buttonData(admin.screen(), 'Далі ▶'));
            const other = admin.screen();
            yield* admin.press(titleData(other, 0));
            const after = yield* draftTeams(sessionId);

            expect(other.text).toContain(`Вибрано: <b>${mover}</b>`);
            expect(teamLabels(other)[0]).toHaveLength(2);
            expect(teamLabels(other)[0]?.every(label => label.startsWith('➡️'))).toBe(true);
            expect(after.teams[2]).toContain(mover);
        })
    );
});
