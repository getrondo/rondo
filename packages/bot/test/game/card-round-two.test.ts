import { layer, expect } from '@effect/vitest';
import { LocaleEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { SessionService } from '@rondo/core';
import { DbService, session, sessionChange, venue, signup, team, lineupEntry, EntryResolutionEnum } from '@rondo/db';
import { recordingTest, makeRecorder } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { PrivateChatService } from '../../src/@generic/service/private-chat.service.ts';
import { handleMinimumTap } from '../../src/game/handler/handle-minimum-tap.handler.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const postsIn = (chatId: number) => recorder.calls.filter(call => call.method === 'sendMessage' && call.payload.chat_id === chatId);

    return { recorder, postsIn };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('game card after the second design round', it => {
    it.effect('saves only the minimum in four taps, sends once on explicit approval and lets the same controls reverse it', () =>
        record(function* ({ recorder, postsIn }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('minimum-only', { groupChatId: -18_009, adminId: 1809 });
            const admin = conversation(recorder, 1809);
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            const before = postsIn(-18_009).length;
            const start = admin.taps();
            yield* admin.type('/games');
            yield* admin.tap('👥 Ліміт');
            const plus = requiredId(admin.screen().buttons[1]?.at(-1)?.callback_data);
            yield* admin.press(plus);
            expect(admin.taps() - start).toBe(4);
            expect(admin.labels().flat()).toContain('📣 Повідомити про мінімум');
            expect(admin.screen().text.startsWith('✅ Мінімум: 11 гравців · Максимум 22')).toBe(true);
            yield* admin.press(plus);
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            expect(game).toMatchObject({ capacityMin: 11, capacityMax: 22 });
            yield* admin.tap('📣 Повідомити про мінімум');
            const preview = admin.screen();
            expect(preview.text).toContain('🏁 Мінімум: 11 гравців · бракує ще 11');
            expect(postsIn(-18_009)).toHaveLength(before);
            yield* admin.tap('✅ Надіслати в «Games»');
            yield* admin.tapOn(preview, '✅ Надіслати в «Games»');
            expect(postsIn(-18_009)).toHaveLength(before + 1);
            expect(postsIn(-18_009).at(-1)?.payload.text).toContain('🏁 Мінімум: 11 гравців');
            const changes = yield* db
                .select()
                .from(sessionChange)
                .where(eq(sessionChange.sessionId, requiredId(game?.id)));
            expect(changes).toHaveLength(1);
            yield* admin.tap('👥 Ліміт');
            yield* admin.press(requiredId(admin.screen().buttons[1]?.[0]?.callback_data));
            expect((yield* seasonFixture.gamesOn(communityId, '2026-11-27'))[0]?.capacityMin).toBe(10);
            expect(admin.screen().text.startsWith('✅ Мінімум: 10 гравців · Максимум 22')).toBe(true);
            yield* admin.press(requiredId(admin.screen().buttons.at(-3)?.at(-1)?.callback_data));
            expect((yield* seasonFixture.gamesOn(communityId, '2026-11-27'))[0]?.capacityMin).toBe(11);
            expect(postsIn(-18_009)).toHaveLength(before + 1);
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('rejects a minimum checked before another admin lowered the maximum and refreshes the old controls', () =>
        record(function* ({ recorder }) {
            const db = yield* DbService;
            const sessions = yield* SessionService;
            const { menuUserOf } = yield* PrivateChatService;
            const { communityId, sessionId } = yield* teamsGame('minimum-race', { groupChatId: -18_019, adminId: 1819, players: 4 });
            const admin = conversation(recorder, 1819);
            const user = yield* menuUserOf(adminNumbered(1819), LocaleEnum.UK).pipe(Effect.flatMap(found => Effect.fromOption(found)));
            yield* admin.type('/games');
            yield* admin.tap('👥 Ліміт');
            const size = admin.screen();
            const plus = requiredId(size.buttons[1]?.at(-1)?.callback_data);
            const game = yield* sessions.require(communityId, sessionId);
            yield* db.update(session).set({ capacityMax: 10 }).where(eq(session.id, sessionId));
            yield* handleMinimumTap(user, game, { args: plus.split(':').slice(3), messageId: size.id, op: 'zi' });
            expect(yield* sessions.require(communityId, sessionId)).toMatchObject({ capacityMin: game.capacityMin, capacityMax: 10 });
            expect(yield* db.select().from(sessionChange).where(eq(sessionChange.sessionId, sessionId))).toHaveLength(0);
            yield* admin.type('/games');
            yield* admin.tap('👥 Ліміт');
            const old = requiredId(admin.screen().buttons[1]?.at(-1)?.callback_data);
            yield* db.update(session).set({ capacityMax: 15 }).where(eq(session.id, sessionId));
            yield* admin.press(old);
            expect(admin.labels().flat()).toContain('Макс. 15');
            expect(recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text).toBeUndefined();
        })
    );

    it.effect('counts a typed squad without a poll in the minimum reminder', () =>
        record(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId, people } = yield* teamsGame('minimum-typed', { groupChatId: -18_018, adminId: 1818, players: 4 });
            yield* db.delete(signup).where(eq(signup.sessionId, sessionId));
            yield* db.insert(team).values({ sessionId, ordinal: 1, publishedAt: new Date('2026-11-26T08:00:00Z') });
            yield* db.insert(lineupEntry).values(
                people.map((personId, index) => ({
                    sessionId,
                    messageId: 1,
                    teamOrdinal: 1,
                    position: index + 1,
                    personId,
                    resolvedBy: EntryResolutionEnum.MANUAL
                }))
            );
            const admin = conversation(recorder, 1818);
            yield* admin.type('/games');
            expect(admin.screen().text).toContain('Bohdan');
            expect(admin.screen().text).toContain('4 з 22');
            yield* admin.tap('👥 Ліміт');
            yield* admin.press(requiredId(admin.screen().buttons[1]?.at(-1)?.callback_data));
            yield* admin.tap('📣 Повідомити про мінімум');
            expect(admin.screen().text).toContain('🏁 Мінімум: 11 гравців · бракує ще 7');
        })
    );

    it.effect('warns about the posted poll and counts guests but not goalkeepers toward the minimum', () =>
        record(function* ({ recorder }) {
            yield* teamsGame('posted-game', { groupChatId: -18_011, adminId: 1811, players: 8, keepers: 1 });
            const admin = conversation(recorder, 1811);
            yield* openEditor(admin);
            yield* admin.tap('Bohdan');
            yield* admin.tap('➕ Bohdan +1');
            yield* admin.type('/games');
            yield* admin.tap('📍 Місце');
            yield* admin.tap('Park Field');
            expect(admin.screen().text).toContain('В опитуванні лишаться старі дані.');
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('👥 Ліміт');
            yield* admin.press(requiredId(admin.screen().buttons[1]?.at(-1)?.callback_data));
            yield* admin.tap('📣 Повідомити про мінімум');
            expect(admin.screen().text).toContain('🏁 Мінімум: 11 гравців · бракує ще 3');
        })
    );

    it.effect('refreshes a stale minimum reminder without overwriting the newer limit or sending before approval', () =>
        record(function* ({ recorder, postsIn }) {
            const db = yield* DbService;
            const { communityId, sessionId: id } = yield* teamsGame('minimum-refresh', { groupChatId: -18_010, adminId: 1810, players: 4 });
            const admin = conversation(recorder, 1810);
            yield* admin.type('/games');
            const before = postsIn(-18_010).length;
            yield* admin.tap('👥 Ліміт');
            yield* admin.press(requiredId(admin.screen().buttons[1]?.at(-1)?.callback_data));
            expect(admin.screen().text.startsWith('✅ Мінімум: 11 гравців · Максимум 22')).toBe(true);
            yield* db.update(session).set({ capacityMin: 12 }).where(eq(session.id, id));
            yield* admin.tap('📣 Повідомити про мінімум');
            expect(admin.screen().text).toContain('🏁 Мінімум: 12 гравців · бракує ще 8');
            expect(admin.screen().text).toContain('Записались: <a');
            yield* db.update(session).set({ capacityMin: 13 }).where(eq(session.id, id));
            yield* admin.tap('✅ Надіслати в «Games»');
            expect(postsIn(-18_010)).toHaveLength(before);
            expect(admin.screen().text).toContain('🏁 Мінімум: 13 гравців · бракує ще 9');
            yield* admin.tap('✅ Надіслати в «Games»');
            expect(postsIn(-18_010)).toHaveLength(before + 1);
            expect(postsIn(-18_010).at(-1)?.payload.text).toContain('🏁 Мінімум: 13 гравців · бракує ще 9');
            expect((yield* seasonFixture.gamesOn(communityId, '2026-11-27'))[0]?.capacityMin).toBe(13);
        })
    );

    it.effect('puts the new limit inside the group notice and says that the list follows', () =>
        record(function* ({ recorder, postsIn }) {
            const { communityId } = yield* seasonFixture.seedSeason('r2-limit', { groupChatId: -18_001, adminId: 1801 });
            const admin = conversation(recorder, adminNumbered(1801));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            const card = admin.screen();
            yield* admin.tap('👥 Ліміт');
            const sizes = admin.labels();
            expect(admin.screen().text).toContain('Максимум 22 · Мінімум 10');
            yield* admin.type('20');
            const ask = admin.screen();
            yield* admin.tap('✅ Змінити й написати в «Games»');
            const notice = String(postsIn(-18_001).at(-1)?.payload.text);
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

            expect(card.text).toContain('Поки ніхто не записався · 22 місця\n🏁 Мінімум: 10 гравців');
            expect(card.text).not.toContain('📣 Опитування:');
            expect(sizes[0]).toEqual(['−1', 'Макс. 22', '+1']);
            expect(ask.text).toMatch(/<blockquote>[\s\S]*👥 Місць: 22 → 20[\s\S]*<\/blockquote>/u);
            expect(ask.text.split('\n').at(-1)).toBe(
                'Опитування в чаті не зміниться, там залишиться старе число місць. Список під опитуванням оновиться сам.'
            );
            expect(recorded.labelsOf(ask)).toEqual(['✅ Змінити й написати в «Games»', 'Змінити без повідомлення', '⬅️ Назад']);
            expect(notice).toContain('👥 Місць: 22 → 20');
            expect(notice).not.toContain('<s>');
            expect(game).toMatchObject({ capacityMax: 20 });
        })
    );

    it.effect('speaks of my chat, not a group, for a game kept with me, in English', () =>
        record(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('r2-mine', { groupChatId: null, adminId: 1802 });
            const admin = conversation(recorder, adminNumbered(1802, 'en'));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Send me the poll');
            yield* admin.tap('✏️ Edit');
            yield* admin.tap('🕖 Time');
            yield* admin.tap('19:30');
            const change = admin.screen();
            yield* admin.tap('⬅️ Back');
            yield* admin.tap('✖️ Cancel game');
            yield* admin.tap('Weather');
            const cancel = admin.screen();

            expect(change.text.split('\n')[0]).toBe('I’ll send you this to forward to the group:');
            expect(change.text).toContain('The poll will keep the old details.');
            expect(change.text).not.toContain('Players will hear');
            expect(recorded.labelsOf(change)).toEqual(['✅ Change and send to me', 'Change without notifying', '⬅️ Back']);
            expect(recorded.labelsOf(cancel)).toEqual(['✅ Cancel and send to me', 'Cancel without notifying', '⬅️ Back']);
        })
    );

    it.effect('accepts a typed date, time and limit on the card with the same warnings and offers every place with a new one', () =>
        record(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('r2-typed-card', { groupChatId: -18_003, adminId: 1803 });
            const admin = conversation(recorder, adminNumbered(1803));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            yield* admin.tap('📅 День');
            const days = admin.labels().flat();
            yield* admin.type('20.11.2026');
            const past = admin.screen().text;
            yield* admin.type('5.12');
            const moved = admin.screen().text;
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('🕖 Час');
            yield* admin.type('25:00');
            const badTime = admin.screen().text;
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('👥 Ліміт');
            yield* admin.type('120');
            const badLimit = admin.screen().text;
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('📍 Місце');
            const places = admin.labels();
            expect(admin.screen().text).toContain('Вибери місце або напиши назву.');
            yield* admin.type('Park Field');
            expect(admin.screen().text).toContain('North Arena → <b>Park Field</b>');
            yield* admin.tap('⬅️ Назад');
            yield* admin.tap('📍 Місце');
            yield* admin.tap('➕ Нове місце');
            yield* admin.type('Quarry Court');
            expect(admin.screen().text).toContain('North Arena → <b>Quarry Court</b>');
            expect(yield* db.select().from(venue).where(eq(venue.name, 'Quarry Court'))).toHaveLength(0);
            yield* admin.tap('⬅️ Назад');
            expect(yield* db.select().from(venue).where(eq(venue.name, 'Quarry Court'))).toHaveLength(0);
            yield* admin.tap('📍 Місце');
            yield* admin.tap('➕ Нове місце');
            yield* admin.type('Quarry Court');
            yield* admin.tap('Змінити без повідомлення');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            const [quarry] = yield* db.select({ id: venue.id }).from(venue).where(eq(venue.name, 'Quarry Court'));

            expect(days.slice(-3)).toEqual(['Сьогодні 26.11', '⬅️ Назад', '🏠 Меню']);
            expect(past.split('\n').at(-1)).toBe('⚠️ Ця дата вже минула. Обери день нижче або напиши, напр. 5.12.');
            expect(moved).toContain('📅 День: Пт 27.11 → Сб 05.12');
            expect(badTime.split('\n').at(-1)).toBe('⚠️ Не зрозумів час. Напиши, напр. 18:45.');
            expect(badLimit.split('\n').at(-1)).toBe('⚠️ Напиши число від 1 до 99.');
            expect(places).toEqual([['Park Field'], ['➕ Нове місце'], ['⬅️ Назад', '🏠 Меню']]);
            expect(admin.labels().at(-1)).toEqual(['⬅️ Усі ігри', '🏠 Меню']);
            expect(game?.venueId).toBe(requiredId(quarry?.id));
        })
    );

    it.effect('lays the card out in a grid with teams alone, cancel and delete on their own rows and capitalised reasons', () =>
        record(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('r2-grid', { groupChatId: -18_004, adminId: 1804 });
            const admin = conversation(recorder, adminNumbered(1804));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            const created = admin.screen();
            yield* admin.tap('✖️ Скасувати гру');
            const reasons = admin.labels();

            expect(recorded.labelsOf(created)).toEqual([
                '🕖 Час',
                '📅 День',
                '📍 Місце',
                '👥 Ліміт',
                '✓ 1 поле',
                '2 поля',
                '⚙️ 90 хв · матч 7′ · до 2 голів',
                '🗑 Видалити гру',
                '✖️ Скасувати гру',
                '⬅️ Усі ігри',
                '🏠 Меню'
            ]);
            expect(created.buttons.map(row => row.length)).toEqual([2, 2, 2, 1, 1, 1, 2]);
            expect(reasons.flat().slice(0, 2)).toEqual(['Погода', 'Мало гравців']);
        })
    );
});
