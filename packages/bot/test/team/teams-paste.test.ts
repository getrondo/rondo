import { layer, expect } from '@effect/vitest';
import { MembershipStatusEnum, SessionStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { TelegramAccountService, SignupService } from '@rondo/core';
import { DbService, processedUpdate, session, signup } from '@rondo/db';
import { recordingTest, makeRecorder } from '@rondo/telegram/testing';
import { eq, and } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { buttonData } from '../@generic/util/button-data.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { draftTeams } from '../@generic/util/draft-teams.util.ts';
import { guestSignups } from '../@generic/util/guest-signups.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { pasteWithStranger } from '../@generic/util/paste-with-stranger.util.ts';
import { playerData } from '../@generic/util/player-data.util.ts';
import { teamLabels } from '../@generic/util/team-labels.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const postsTo = (chatId: number) => recorder.calls.filter(call => call.payload.chat_id === chatId && call.method === 'sendMessage');

    return { recorder, postsTo };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('pasted line-ups', it => {
    it.effect('keeps a name pasted twice in its first team, says so and posts without an error', () =>
        record(function* ({ recorder, postsTo }) {
            const { sessionId } = yield* teamsGame('teams-paste-twice', { groupChatId: -3301, adminId: 331, players: 8 });
            const admin = conversation(recorder, adminNumbered(331));
            yield* openEditor(admin);
            yield* admin.type('🔴 Andriy, Bohdan, Vasyl, Hryhoriy\n🔵 Andriy, Dmytro, Yevhen, Zakhar, Ivan');
            const pasted = admin.screen();
            const { teams } = yield* draftTeams(sessionId);
            yield* admin.press(buttonData(pasted, '⬅️ Назад'));
            yield* admin.press(buttonData(admin.screen(), '✅ Надіслати в «Games»'));

            expect(pasted.text).toContain('«Andriy» двічі у списку — лишив у 🔴.');
            expect(teams.flat().filter(name => name === 'Andriy')).toHaveLength(1);
            expect(teams[0]).toContain('Andriy');
            expect(postsTo(-3301)).toHaveLength(1);
        })
    );

    it.effect('offers no partial undo for several guests in a paste', () =>
        record(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('teams-paste-many', { groupChatId: -3933, adminId: 3933, players: 8 });
            const admin = conversation(recorder, 3933);
            yield* openEditor(admin);
            yield* admin.type('🔴 Andriy +1, Bohdan, Vasyl, Hryhoriy\n🔵 Dmytro +1, Yevhen, Zakhar, Ivan');
            expect(yield* guestSignups(sessionId)).toHaveLength(2);
            expect(admin.labels().flat()).not.toContain('↩️ Скасувати');
        })
    );

    it.effect('answers typed guests for a cancelled game with the reason instead of an error', () =>
        record(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* teamsGame('teams-paste-cancelled', { groupChatId: -3302, adminId: 332, players: 8 });
            const admin = conversation(recorder, adminNumbered(332));
            yield* openEditor(admin);
            yield* db.update(session).set({ status: SessionStatusEnum.CANCELLED }).where(eq(session.id, sessionId));
            yield* admin.type('Andriy +1');
            const receipts = yield* db.select().from(processedUpdate).where(eq(processedUpdate.guestSessionId, sessionId));

            expect(receipts).toEqual([]);
            expect(yield* guestSignups(sessionId)).toEqual([]);

            expect(admin.screen().text).toContain('⚠️ Гра вже завершена або скасована, нічого не надіслано.');
            expect(admin.screen().text).toContain('✏️ <b>Склади');
        })
    );

    it.effect('takes each answer to a pasted question once, keeps the keeper mark on the member and not on his guest', () =>
        record(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('teams-paste-questions', { groupChatId: -3303, adminId: 333, players: 23 });
            const admin = conversation(recorder, adminNumbered(333));
            yield* openEditor(admin);
            yield* admin.type('🔴 Andriy, Bohdan, Vasyl 🧤 +1\n🔵 Hryhoriy, Dmytro, Yevhen');
            const first = admin.screen();
            const skip = buttonData(first, '⏭ Пропустити');
            yield* admin.press(skip);
            const second = admin.screen();
            yield* admin.press(skip);
            const repeated = admin.screen();
            yield* admin.press(buttonData(repeated, teamLabels(repeated)[0]?.[0] ?? ''));
            const { teams, row } = yield* draftTeams(sessionId);

            expect(first.text).toContain('«Andriy» — хто саме?');
            expect(second.text).toContain('«Bohdan» — хто саме?');
            expect(repeated.text).toContain('«Bohdan» — хто саме?');
            expect(teams[0]).toEqual(expect.arrayContaining(['Bohdan', 'Vasyl']));
            expect(
                row.state.teams[0]?.flatMap((personId, index) => (row.state.keepers.includes(personId) ? [teams[0]?.[index]] : []))
            ).toEqual(['Vasyl']);
        })
    );

    it.effect('leaves two players who are not in a team yet where they are when one is tapped after the other', () =>
        record(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('teams-paste-pending', { groupChatId: -3304, adminId: 334, players: 10 });
            const admin = conversation(recorder, adminNumbered(334));
            yield* openEditor(admin);
            yield* admin.type('🔴 Andriy, Bohdan, Vasyl, Hryhoriy\n🔵 Dmytro, Yevhen, Zakhar, Ivan');
            const before = yield* draftTeams(sessionId);
            yield* admin.press(playerData(admin.screen(), 'Kyrylo'));
            yield* admin.press(playerData(admin.screen(), 'Lev'));
            const after = yield* draftTeams(sessionId);

            expect(before.pending).toEqual(['Kyrylo', 'Lev']);
            expect(after.pending).toEqual(['Kyrylo', 'Lev']);
            expect(after.row.version).toBe(before.row.version);
        })
    );

    it.effect('stops waiting for a guest name when the admin changes language', () =>
        record(function* ({ recorder }) {
            for (const id of [3876, 3877]) {
                const { sessionId } = yield* teamsGame(`teams-guest-language-${id}`, { groupChatId: -id, adminId: id, players: 8 });
                const admin = conversation(recorder, id);
                yield* admin.type('/start');
                const start = admin.screen();
                yield* openEditor(admin);
                yield* admin.tap('Хтось прийшов');
                yield* admin.tap('✍️ Інший');
                if (id === 3876) {
                    yield* admin.type('/language');
                    yield* admin.tap('English');
                } else {
                    yield* admin.tapOn(start, '🌐 Мова');
                }
                yield* admin.type('Who is playing?');
                expect(yield* guestSignups(sessionId)).toEqual([]);
                expect((yield* draftTeams(sessionId)).teams.flat()).toHaveLength(8);
            }
        })
    );

    it.effect('gives a typed guest the host that was tapped even when the list of players changed in between', () =>
        record(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId, people } = yield* teamsGame('teams-guest-host', { groupChatId: -3305, adminId: 335, players: 10 });
            const admin = conversation(recorder, adminNumbered(335));
            yield* openEditor(admin);
            yield* admin.tap('Lev');
            yield* admin.tap('✍️ Імʼя гостя');
            expect(admin.screen().text).toContain('Як звати гостя? Його запрошує Lev.');
            yield* db
                .update(signup)
                .set({ status: SignupStatusEnum.OUT })
                .where(and(eq(signup.sessionId, sessionId), eq(signup.personId, requiredId(people[0]))));
            yield* admin.type('Friend');
            const [guest] = yield* db
                .select({ hostId: signup.guestOfPersonId })
                .from(signup)
                .where(and(eq(signup.sessionId, sessionId), eq(signup.isGuest, true)));

            expect(guest?.hostId).toBe(people[9]);
        })
    );

    it.effect('adds one waiting guest when the place button of a full game is tapped twice', () =>
        record(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* teamsGame('teams-guest-full', { groupChatId: -3306, adminId: 336, players: 22 });
            const admin = conversation(recorder, adminNumbered(336));
            yield* openEditor(admin);
            yield* admin.tap('Lev');
            yield* admin.tap('➕ Lev');
            const place = admin.screen();
            const button = buttonData(place, '⏳ Додати в чергу');
            yield* admin.press(button);
            yield* admin.press(button);
            const guests = yield* db
                .select({ status: signup.status })
                .from(signup)
                .where(and(eq(signup.sessionId, sessionId), eq(signup.isGuest, true)));

            expect(guests.map(guest => guest.status)).toEqual(['waitlisted']);
            yield* admin.tap('↩️ Скасувати');
            expect(admin.screen().text).toContain('↩️ Lev +1 більше не в списку');
            expect(admin.screen().text).not.toContain('⏳ У черзі');
            const [after] = yield* db
                .select()
                .from(signup)
                .where(and(eq(signup.sessionId, sessionId), eq(signup.isGuest, true)));
            expect(after?.status).toBe(SignupStatusEnum.OUT);
        })
    );

    it.effect('never brings back a player who left, never drops one who came and never moves a locked one', () =>
        record(function* ({ recorder }) {
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* teamsGame('teams-undo', { groupChatId: -3701, adminId: 371, players: 12 });
            const admin = conversation(recorder, adminNumbered(371));
            yield* openEditor(admin);
            const start = yield* draftTeams(sessionId);
            const first = requiredId(start.teams[0]?.[0]);
            const second = requiredId(start.teams[1]?.[0]);
            yield* admin.press(playerData(admin.screen(), first));
            yield* admin.press(playerData(admin.screen(), second));
            const leaver = requiredId(start.teams[0]?.[1]);
            yield* db
                .update(signup)
                .set({ status: SignupStatusEnum.OUT })
                .where(and(eq(signup.sessionId, sessionId), eq(signup.personId, requiredId(start.row.state.teams[0]?.[1]))));
            const comer = yield* telegramAccountService.syncMember(
                communityId,
                { id: 937_101n, firstName: 'Comer' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(signup).values({ sessionId, personId: comer, status: SignupStatusEnum.IN });
            yield* openEditor(admin);
            yield* admin.press(buttonData(admin.screen(), '↩️ Скасувати'));
            const undone = yield* draftTeams(sessionId);
            const locked = requiredId(undone.teams[1]?.[0]);
            yield* admin.press(playerData(admin.screen(), locked));
            yield* admin.press(buttonData(admin.screen(), '🔒 Не чіпати'));
            yield* admin.press(buttonData(admin.screen(), '⬅️ Назад'));
            const variants = [];

            for (let turn = 0; turn < 2; turn += 1) {
                const shown = admin.screen();
                expect(shown.buttons.flat().some(button => button.text.startsWith('🔀 Інший варіант'))).toBe(true);
                yield* admin.press(buttonData(shown, '🔀 Інший варіант'));
                variants.push(yield* draftTeams(sessionId));
            }

            for (const shown of [undone, ...variants]) {
                expect([...shown.teams.flat(), ...shown.pending]).not.toContain(leaver);
                expect([...shown.teams.flat(), ...shown.pending]).toContain('Comer');
            }

            for (const shown of variants) {
                expect(shown.teams[1]).toContain(locked);
                expect(shown.pending).toEqual([]);
            }
        })
    );

    it.effect('places a guest named twice, by his host and by his own name, only in the first team', () =>
        record(function* ({ recorder }) {
            const signupService = yield* SignupService;

            const { sessionId, communityId, people } = yield* teamsGame('teams-paste-guest-twice', {
                groupChatId: -3307,
                adminId: 337,
                players: 8
            });
            yield* signupService.addGuests(
                { communityId, sessionId, actorPersonId: null },
                { hostPersonId: requiredId(people[0]), count: 1, name: 'Friend Mark' }
            );
            const admin = conversation(recorder, adminNumbered(337));
            yield* openEditor(admin);
            yield* admin.type('🔴 Andriy +1, Bohdan, Vasyl, Hryhoriy\n🔵 Friend Mark, Dmytro, Yevhen, Zakhar, Ivan');
            const { teams } = yield* draftTeams(sessionId);

            expect(teams.flat().filter(name => name === 'Friend Mark')).toHaveLength(1);
            expect(teams[0]).toContain('Friend Mark');
        })
    );

    it.effect('places a guest described twice by his host only in the first team', () =>
        record(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('teams-paste-friend-twice', { groupChatId: -3308, adminId: 338, players: 8 });
            const admin = conversation(recorder, adminNumbered(338));
            yield* openEditor(admin);
            yield* admin.type('🔴 Andriy +1, Bohdan, Vasyl, Hryhoriy\n🔵 Friend Andriy, Dmytro, Yevhen, Zakhar, Ivan');
            const { row } = yield* draftTeams(sessionId);
            const placed = row.state.teams.flat();

            expect(placed).toHaveLength(new Set(placed).size);
        })
    );

    it.effect('undo withdraws the guest added by name in a pasted lineup', () =>
        record(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* teamsGame('teams-paste-undo', { groupChatId: -3960, adminId: 3960, players: 10 });
            const admin = conversation(recorder, 3960);
            yield* admin.press(yield* pasteWithStranger(admin));
            expect((yield* draftTeams(sessionId)).teams.flat()).toContain('Stranger');
            yield* admin.tap('↩️ Скасувати');
            expect((yield* draftTeams(sessionId)).teams.flat()).not.toContain('Stranger');
            const [after] = yield* db
                .select()
                .from(signup)
                .where(and(eq(signup.sessionId, sessionId), eq(signup.isGuest, true)));
            expect(after?.status).toBe(SignupStatusEnum.OUT);
        })
    );

    it.effect('adds an unknown name once when the answer is tapped again after the screen could not be shown', () =>
        record(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('teams-paste-retry', { groupChatId: -3309, adminId: 339, players: 10 });
            const admin = conversation(recorder, adminNumbered(339));
            const add = yield* pasteWithStranger(admin);
            recorder.failures.set('editMessageText', new Error('socket hang up'));
            recorder.failures.set('sendMessage', new Error('socket hang up'));
            yield* admin.press(add).pipe(Effect.ignore);
            recorder.failures.delete('editMessageText');
            recorder.failures.delete('sendMessage');
            yield* admin.press(add);
            const guests = yield* guestSignups(sessionId);

            expect(add).not.toBe('m:gone');
            expect(guests).toHaveLength(1);
        })
    );
});
