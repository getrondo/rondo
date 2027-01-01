import { layer, expect } from '@effect/vitest';
import { SessionIdSchema } from '@rondo/contracts';
import { DbService, adminState, roleGrant } from '@rondo/db';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import { eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';

import { fromShortId } from '../../src/@generic/util/from-short-id.util.ts';
import { toShortId } from '../../src/@generic/util/to-short-id.util.ts';
import { TeamEntryService } from '../../src/team/service/team-entry.service.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { pasteWithStranger } from '../@generic/util/paste-with-stranger.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

const member = { id: 777, is_bot: false as const, first_name: 'Member', language_code: 'ru' };

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('admin menu', it => {
    it.effect('round-trips ids in 22 characters', () =>
        Effect.sync(() => {
            const id = '019ab2c3-4d5e-7f60-8a9b-0c1d2e3f4a5b';

            expect(toShortId(id)).toHaveLength(22);
            expect(fromShortId(toShortId(id), SessionIdSchema)).toBe(id);
            expect(fromShortId('not-an-id', SessionIdSchema)).toBeNull();
        })
    );

    it.effect('greets an admin with the home screen and a member with one line', () =>
        recordTelegram(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('menu-home', { groupChatId: -3001, adminId: 301 });
            const admin = conversation(recorder, adminNumbered(301));
            const stranger = conversation(recorder, member);
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            yield* admin.type('/start');
            const start = admin.screen();
            yield* admin.type('/menu');
            const home = admin.screen();
            yield* stranger.type('/start');
            const commands = recorder.calls.findLast(call => call.method === 'setMyCommands')?.payload;

            expect(home.text).toContain('Наступна гра: <b>Пт 27.11 19:00 · North Arena</b>, записались 0 з 22');
            expect(home.buttons.flat()).toHaveLength(4);
            expect(start.text).toBe(
                'Привіт, Admin 301. Зберемо гру за пару дотиків. Спершу покажу опитування, без твого ✅ нічого не надішлю.'
            );
            expect(start.buttons.map(row => row.map(button => button.text))).toEqual([['➕ Нова гра', '📅 Ігри']]);
            expect(stranger.screen().text).toContain('Пока я работаю с администраторами');
            expect(commands).toMatchObject({ scope: { type: 'chat', chat_id: 301 } });
        })
    );

    it.effect('edits one message through games, card, Back and Home, and ignores an unchanged message', () =>
        recordTelegram(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('menu-nav', { groupChatId: -3002, adminId: 302 });
            const admin = conversation(recorder, adminNumbered(302));
            yield* admin.type('/menu');
            const home = admin.screen();
            yield* admin.tap('📅 Ігри');
            yield* admin.tap('🗂 Минулі');
            const past = admin.screen();
            yield* admin.tap('Пт 20.11 19:00');
            const card = admin.screen();
            yield* admin.tap('⬅️ Назад');
            const games = admin.screen();
            yield* admin.tap('🏠 Меню');
            const sends = recorder.calls.filter(call => call.method === 'sendMessage').length;
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Bad Request: message is not modified'));
            yield* admin.tap('📅 Ігри');
            const unchanged = recorder.calls.filter(call => call.method === 'sendMessage').length;
            recorder.failures.set('editMessageText', refusal('editMessageText', 'Bad Request: message to edit not found'));
            yield* admin.tap('📅 Ігри');
            recorder.failures.delete('editMessageText');
            const fallback = recorder.calls.filter(call => call.method === 'sendMessage').length;

            expect([card.id, games.id].every(id => id === home.id)).toBe(true);
            expect(admin.screen().id).not.toBe(home.id);
            expect(card.text).toContain('Зіграно');
            expect(card.buttons.flat().map(button => button.text)).toEqual(['⬅️ Назад', '🏠 Меню']);
            expect(past.buttons.flat().map(button => button.text)).toContain('Пт 20.11 19:00 · North Arena');
            expect(past.buttons.flat().map(button => button.text)).not.toContain('Вт 24.11 20:00');
            expect(games.buttons.map(row => row.map(button => button.text))).toEqual([['🗂 Минулі'], ['➕ Нова гра'], ['🏠 Меню']]);
            expect(unchanged).toBe(sends);
            expect(fallback).toBe(unchanged + 1);
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('answers a failed games lookup with a retry message and keeps the query error', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            yield* seasonFixture.seedSeason('menu-lookup', { groupChatId: null, adminId: 397 });
            const admin = conversation(recorder, 397);
            yield* admin.type('/menu');
            const home = admin.screen();
            yield* db.execute(sql`alter table scheduling.session rename to unavailable`);
            const failure = yield* admin
                .tap('📅 Ігри')
                .pipe(
                    Effect.ensuring(db.execute(sql`alter table scheduling.unavailable rename to session`).pipe(Effect.orDie)),
                    Effect.flip
                );
            expect(failure._tag).toBe('EffectDrizzleQueryError');
            expect(admin.screen()).toEqual(home);
            expect(recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text).toContain('Спробуй ще раз');
        })
    );

    it.effect('reports an unreadable draft once when a tap gets a stale reply', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('menu-invalid', { groupChatId: -3004, adminId: 304 });
            const admin = conversation(recorder, adminNumbered(304));
            yield* admin.type('/newgame');
            const [row] = yield* db
                .update(adminState)
                .set({ draft: { obsolete: 'private value' } })
                .where(eq(adminState.tgUserId, 304n))
                .returning({ revision: adminState.revision });
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            yield* admin.tap('+1').pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));

            expect(logs.flat()).toEqual(['dialog_draft_invalid', { communityId, revision: row?.revision }]);
            expect(String(recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text)).toContain('застарів');
        })
    );

    it.effect('explains a stale button and changes nothing for a revoked admin', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('menu-revoked', { groupChatId: -3003, adminId: 303 });
            const admin = conversation(recorder, adminNumbered(303));
            yield* admin.type('/newgame');
            const old = admin.screen();
            yield* admin.type('/newgame');
            yield* admin.tapOn(old, '+1');
            const stale = recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload;
            yield* db
                .update(roleGrant)
                .set({ valid: sql`tstzrange('2020-01-01', '2020-01-02')` })
                .where(eq(roleGrant.communityId, communityId));
            yield* admin.press('m:gl');
            const revoked = recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload;

            expect(String(stale?.text)).toContain('застарів');
            expect(String(revoked?.text)).toContain('більше не адміністратор');
            expect(admin.screen().buttons).toEqual([]);
        })
    );

    it.effect('answers a transaction failure with a retry message and keeps the SQL error', () =>
        recordTelegram(function* ({ recorder }) {
            yield* teamsGame('menu-transaction', { groupChatId: -3963, adminId: 3963, players: 10 });
            const admin = conversation(recorder, 3963);
            const add = yield* pasteWithStranger(admin);
            const db = yield* DbService;
            // Postgres rejects changing isolation after the paste transaction has already read the draft
            const placePaste = () => db.transaction(() => Effect.die('unexpected isolation change'), { isolationLevel: 'serializable' });
            const failure = yield* admin.press(add).pipe(
                Effect.updateService(TeamEntryService, service => ({ ...service, placePaste })),
                Effect.flip
            );

            expect(failure._tag).toBe('SqlError');
            expect(recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text).toContain('Спробуй ще раз');
        })
    );
});
