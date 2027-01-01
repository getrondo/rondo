import { expect, layer } from '@effect/vitest';
import { MembershipStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { TelegramAccountService, SessionService, ErasureService } from '@rondo/core';
import { DbService, adminState, person, processedUpdate, signup, venue } from '@rondo/db';
import { recordTelegram, refusal, type TelegramRecorderInterface } from '@rondo/telegram/testing';
import { and, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';

import { teamsCallback } from '../../src/@generic/util/teams-callback.util.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { updates } from '../@generic/constant/updates.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { buttonData } from '../@generic/util/button-data.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { guestSignups } from '../@generic/util/guest-signups.util.ts';
import { listGame } from '../@generic/util/list-game.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

type Admin = ReturnType<typeof conversation>;

const refuse = Effect.fn('Test.refuse')(function* (recorder: TelegramRecorderInterface, input: ReturnType<Admin['type']>) {
    recorder.failures.set('editMessageText', refusal('editMessageText', 'Bad Request: message to edit not found'));
    recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden', { error_code: 403 }));
    const failed = yield* Effect.flip(input).pipe(Effect.ensuring(Effect.sync(() => recorder.failures.clear())));
    if (failed._tag !== 'TelegramApiError') {
        return yield* failed;
    }
    const payload = recorder.calls.at(-1)?.payload;
    return { text: payload?.text, buttons: recorded.keyboardOf(payload?.reply_markup) };
});

const retry = Effect.fn('Test.retry')(function* (recorder: TelegramRecorderInterface, admin: Admin, text: string) {
    const db = yield* DbService;
    const input = admin.type(text);
    const updateId = updates.current;
    const expected = yield* refuse(recorder, input);
    const start = recorder.calls.length;
    yield* input;
    const assisted = recorder.calls.slice(start).some(call => call.method === 'sendChatAction');
    const [row] = yield* db.select().from(processedUpdate).where(eq(processedUpdate.updateId, updateId));
    return { screen: admin.screen(), expected, row, assisted };
});

const checkRetry = ({ screen, expected, row, assisted }: Effect.Success<ReturnType<typeof retry>>) => {
    expect(screen).toMatchObject(expected);
    expect(assisted).toBe(false);
    expect(row).toMatchObject({ attempts: 2, typedReply: null });
    expect(row?.doneAt).toBeInstanceOf(Date);
};

const loseAnswer = Effect.fn('Test.loseAnswer')(function* (recorder: TelegramRecorderInterface, input: ReturnType<Admin['type']>) {
    recorder.failures.set('sendMessage', new Error('socket hang up'));
    const failure = yield* Effect.flip(input).pipe(Effect.ensuring(Effect.sync(() => recorder.failures.delete('sendMessage'))));
    const payload = recorder.calls.at(-1)?.payload;
    const screen = { id: 3301, text: String(payload?.text), buttons: recorded.keyboardOf(payload?.reply_markup) };
    return { screen, failure };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('repeated private text', it => {
    it.effect('keeps the venue name out of the address and the time out of the size after refused wizard replies', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('typed-wizard', { groupChatId: -9401, adminId: 9401 });
            const admin = conversation(recorder, 9401);
            yield* admin.type('/newgame');
            yield* admin.tap('🛠 З нуля');
            checkRetry(yield* retry(recorder, admin, '28.11'));
            yield* admin.tap('➕ Нове місце');
            checkRetry(yield* retry(recorder, admin, 'Hill Court'));
            expect(admin.labels().flat()).toContain('⏭ Пропустити');
            const address = db
                .select({ address: venue.address })
                .from(venue)
                .where(and(eq(venue.communityId, communityId), eq(venue.name, 'Hill Court')));
            expect(yield* address).toEqual([{ address: null }]);
            checkRetry(yield* retry(recorder, admin, 'Hill Lane 8'));
            expect(yield* address).toEqual([{ address: 'Hill Lane 8' }]);
            checkRetry(yield* retry(recorder, admin, '19'));
            expect(admin.screen().text).toContain('Максимум гравців?');
            checkRetry(yield* retry(recorder, admin, '16'));
            yield* admin.tap('💾 Зберегти без опитування');
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-28')).toMatchObject([
                { startsAt: new Date('2026-11-28T18:00:00Z'), capacityMax: 16 }
            ]);
        })
    );

    it.effect('restores refused confirmations for typed times, days, places and limits without asking the assistant', () =>
        recordTelegram(function* ({ recorder }) {
            for (const { adminId, button, text } of [
                { adminId: 9402, button: '🕖 Час', text: '20:15' },
                { adminId: 9403, button: '📅 День', text: '28.11' },
                { adminId: 9404, button: '📍 Місце', text: 'Park Field' },
                { adminId: 9405, button: '👥 Ліміт', text: '20' }
            ]) {
                const db = yield* DbService;
                yield* teamsGame(`typed-change-${adminId}`, { groupChatId: -adminId, adminId, players: 0 });
                const admin = conversation(recorder, adminId);
                yield* admin.type('/games');
                yield* admin.tap(button);
                checkRetry(yield* retry(recorder, admin, text));
                const [dialog] = yield* db
                    .select()
                    .from(adminState)
                    .where(eq(adminState.tgUserId, BigInt(adminId)));
                expect(dialog).toMatchObject({ draft: { view: 'confirm' }, messageId: admin.screen().id });
                yield* admin.tap('Змінити без повідомлення');
                expect(admin.screen().text).toContain(text);
            }
        })
    );

    it.effect('replays the saved card for a silent limit increase and a typed duration', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* teamsGame('typed-limits', { groupChatId: -9406, adminId: 9406, players: 0 });
            const admin = conversation(recorder, 9406);
            yield* admin.type('/games');
            yield* admin.tap('👥 Ліміт');
            checkRetry(yield* retry(recorder, admin, '24'));
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toMatchObject([{ capacityMax: 24 }]);
            yield* admin.tap('⚙️');
            yield* admin.tap('Вся гра');
            checkRetry(yield* retry(recorder, admin, '601'));
            checkRetry(yield* retry(recorder, admin, '125'));
            expect(admin.screen().text).toContain('✓ 🕒 Вся гра: 125 хв');
        })
    );

    it.effect('keeps a known player and a paste question in the first game when a second name prompt opens', () =>
        recordTelegram(function* ({ recorder }) {
            for (const { adminId, kind, input } of [
                { adminId: 9407, kind: 'known player', input: 'Martin' },
                { adminId: 9408, kind: 'paste question', input: '🔴 Andriy, Bohdan, Stranger\n🔵 Dmytro, Yevhen, Zakhar' }
            ]) {
                const db = yield* DbService;
                const accounts = yield* TelegramAccountService;
                const sessions = yield* SessionService;
                const { communityId, sessionId } = yield* teamsGame(`typed-teams-${adminId}`, {
                    groupChatId: -adminId,
                    adminId,
                    players: 8
                });
                const player = yield* accounts.syncMember(
                    communityId,
                    { id: BigInt(adminId + 100), firstName: 'Martin' },
                    MembershipStatusEnum.ACTIVE
                );
                const admin = conversation(recorder, adminId);
                yield* openEditor(admin);
                if (kind === 'known player') {
                    yield* admin.tap('Хтось прийшов');
                    yield* admin.tap('✍️ Інший');
                }
                const typed = admin.type(input);
                const expected = yield* refuse(recorder, typed);
                const other = yield* sessions.create({
                    communityId,
                    timezone: 'Europe/Vienna',
                    localDate: '2026-11-28',
                    localTime: '19:00',
                    venueId: null,
                    capacityMax: 22,
                    title: null,
                    actorPersonId: null
                });
                yield* admin.press(teamsCallback.build({ sessionId: other, version: 0, page: 0 }, 'e'));
                yield* admin.tap('Хтось прийшов');
                yield* admin.tap('✍️ Інший');
                yield* typed;
                expect(admin.screen()).toMatchObject(expected);
                const label = kind === 'known player' ? 'Martin' : 'Додати як гостей';
                expect(teamsCallback.parse(buttonData(admin.screen(), label))?.sessionId).toBe(sessionId);
                if (kind === 'known player') {
                    expect(yield* db.select({ sessionId: signup.sessionId }).from(signup).where(eq(signup.personId, player))).toEqual([
                        { sessionId }
                    ]);
                } else {
                    yield* admin.tap(label);
                    expect(yield* guestSignups(sessionId)).toHaveLength(1);
                }
                expect(yield* db.select().from(signup).where(eq(signup.sessionId, other))).toEqual([]);
            }
        })
    );

    it.effect('hands unmatched text to the assistant once even when another prompt opens', () =>
        recordTelegram(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('typed-assistant', { groupChatId: -9409, adminId: 9409 });
            const admin = conversation(recorder, 9409);
            const question = admin.type('Who is playing?');
            yield* question;
            yield* admin.type('/newgame');
            yield* admin.tap('North Arena');
            yield* admin.tap('➕ Нове місце');
            const prompt = admin.screen();
            yield* question;
            expect(admin.screen()).toEqual(prompt);
            expect(recorder.calls.filter(call => call.method === 'sendChatAction')).toHaveLength(1);
        })
    );

    it.effect('erases a refused reply with a player name and keeps the original input consumed', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const erasure = yield* ErasureService;
            for (const [adminId, name, displayed] of [
                [9410, 'A&B', 'A&amp;B'],
                [9416, 'Al', 'Al']
            ] as const) {
                const { communityId, people } = yield* teamsGame(`typed-erasure-${adminId}`, {
                    groupChatId: -adminId,
                    adminId,
                    players: 8
                });
                const personId = requiredId(people[1]);
                yield* db.update(person).set({ displayName: name }).where(eq(person.id, personId));
                const admin = conversation(recorder, adminId);
                yield* openEditor(admin);
                const input = admin.type(`${name} +1`);
                const receipt = () => db.select().from(processedUpdate).where(eq(processedUpdate.updateId, updates.current));
                yield* refuse(recorder, input);
                const [before] = yield* receipt();
                expect(JSON.stringify(before?.typedReply)).toContain(`${displayed} +1`);
                yield* erasure.erase({ communityId, personId });
                const start = recorder.calls.length;
                yield* input;
                expect(recorder.calls.slice(start)).toEqual([]);
                expect(yield* receipt()).toMatchObject([{ attempts: 1, typedReply: null, doneAt: before?.doneAt }]);
            }
        })
    );

    it.effect('binds a lost wizard reply only on a matching tap and never sends it again', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            yield* seasonFixture.seedSeason('typed-lost-new', { groupChatId: -9411, adminId: 9411 });
            const admin = conversation(recorder, 9411);
            yield* admin.type('/newgame');
            yield* admin.tap('North Arena');
            yield* admin.tap('➕ Нове місце');
            const old = admin.screen();
            const input = admin.type('Quarry Court');
            const { screen, failure } = yield* loseAnswer(recorder, input);
            expect(failure).toMatchObject({ isUncertain: true });
            const start = recorder.calls.length;
            yield* input;
            expect(recorder.calls.slice(start)).toEqual([]);
            yield* admin.tapOn(old, 'Назад');
            const pending = () => db.select().from(adminState).where(eq(adminState.tgUserId, 9411n));
            expect(yield* pending()).toMatchObject([{ messageId: null, draft: { view: 'map' } }]);
            yield* admin.tapOn(screen, '⏭ Пропустити');
            expect(yield* pending()).toMatchObject([{ messageId: screen.id, draft: { view: 'main' } }]);
            expect(admin.screen().text).toContain('Quarry Court');
            yield* admin.tapOn({ ...admin.screen(), id: 3302 }, 'Макс. 15');
            expect(yield* pending()).toMatchObject([{ messageId: screen.id, draft: { view: 'main' } }]);
        })
    );

    it.effect('accepts a game confirmation after Telegram loses the send response', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* teamsGame('typed-lost-change', { groupChatId: -9412, adminId: 9412, players: 0 });
            const admin = conversation(recorder, 9412);
            yield* admin.type('/games');
            yield* admin.tap('🕖 Час');
            const input = admin.type('20:15');
            const { screen, failure } = yield* loseAnswer(recorder, input);
            expect(failure).toMatchObject({ isUncertain: true });
            yield* admin.tapOn(screen, 'Змінити без повідомлення');
            yield* input;
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toMatchObject([{ startsAt: new Date('2026-11-27T19:15:00Z') }]);
            expect(admin.screen().text).toContain('20:15');
        })
    );

    it.effect('answers a paste once after the send response or its message id write was lost', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            for (const adminId of [9413, 9414]) {
                const { sessionId } = yield* teamsGame(`typed-lost-paste-${adminId}`, { groupChatId: -adminId, adminId, players: 8 });
                const admin = conversation(recorder, adminId);
                yield* openEditor(admin);
                const input = admin.type('🔴 Andriy, Bohdan, Stranger\n🔵 Dmytro, Yevhen, Zakhar');
                let delivered;
                if (adminId === 9413) {
                    const { screen, failure } = yield* loseAnswer(recorder, input);
                    expect(failure).toMatchObject({ isUncertain: true });
                    delivered = screen;
                } else {
                    yield* db.execute(
                        sql`alter table comms.admin_state add constraint reject_id check (message_id is null or draft -> 'paste' -> 'teams' is null) not valid`
                    );
                    const failed = yield* Effect.flip(input).pipe(
                        Effect.ensuring(db.execute(sql`alter table comms.admin_state drop constraint reject_id`).pipe(Effect.orDie))
                    );
                    expect(failed._tag).toBe('EffectDrizzleQueryError');
                    delivered = admin.screen();
                }
                const [pending] = yield* db
                    .select()
                    .from(adminState)
                    .where(eq(adminState.tgUserId, BigInt(adminId)));
                const button = buttonData(delivered, 'Додати як гостей');
                const revision = Number(teamsCallback.parse(button)?.args[0]);
                expect(pending).toMatchObject({ messageId: null, draft: { paste: { revision } } });
                const start = recorder.calls.length;
                yield* input;
                expect(recorder.calls.slice(start)).toEqual([]);
                yield* admin.tapOn(delivered, 'Додати як гостей');
                yield* admin.tapOn(delivered, 'Додати як гостей');
                expect(yield* guestSignups(sessionId)).toHaveLength(1);
            }
        })
    );

    it.effect('settles an unreadable saved reply with a stale screen and only a warning code', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            yield* seasonFixture.seedSeason('typed-invalid', { groupChatId: -9415, adminId: 9415 });
            const admin = conversation(recorder, 9415);
            yield* admin.type('/newgame');
            yield* admin.tap('North Arena');
            yield* admin.tap('➕ Нове місце');
            const input = admin.type('Never create this');
            const updateId = updates.current;
            yield* db.insert(processedUpdate).values({ updateId, at: new Date(0), doneAt: new Date(0), typedReply: { future: 'private' } });
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            yield* input.pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            yield* input;
            expect(logs.flat()).toEqual(['typed_reply_invalid']);
            expect(admin.screen().text).toContain('Цей екран застарів');
            expect(yield* db.select().from(venue).where(eq(venue.name, 'Never create this'))).toEqual([]);
            const [claim] = yield* db.select().from(processedUpdate).where(eq(processedUpdate.updateId, updateId));
            expect(claim).toMatchObject({ attempts: 2, typedReply: null });
        })
    );

    it.effect('rejects a confirmation from before erasure when its replacement has no message id', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const erasure = yield* ErasureService;
            const accounts = yield* TelegramAccountService;
            const { communityId } = yield* teamsGame('typed-return', { groupChatId: -9417, adminId: 9417, players: 0 });
            const admin = conversation(recorder, 9417);
            yield* admin.type('/games');
            yield* admin.tap('🕖 Час');
            yield* admin.type('20:15');
            const old = admin.screen();
            const personId = requiredId(yield* accounts.personIdOf(9417n));
            yield* accounts.ensureMembership(communityId, personId);
            yield* erasure.erase({ communityId, personId });
            yield* seasonFixture.grantOrganizer(communityId, 9417);
            yield* admin.type('/games');
            yield* admin.tap('🕖 Час');
            const { screen } = yield* loseAnswer(recorder, admin.type('21:15'));
            const label = 'Змінити без повідомлення';
            expect(buttonData(old, label)).not.toBe(buttonData(screen, label));
            yield* admin.tapOn(old, label);
            expect(yield* db.select().from(adminState).where(eq(adminState.tgUserId, 9417n))).toMatchObject([{ messageId: null }]);
            yield* admin.tapOn(screen, label);
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toMatchObject([{ startsAt: new Date('2026-11-27T20:15:00Z') }]);
        })
    );

    it.effect('settles a delivered confirmation or paste question without sending a second copy', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            for (const adminId of [9418, 9419]) {
                yield* teamsGame(`typed-settle-${adminId}`, { groupChatId: -adminId, adminId, players: 8 });
                const admin = conversation(recorder, adminId);
                if (adminId === 9418) {
                    yield* admin.type('/games');
                    yield* admin.tap('🕖 Час');
                } else {
                    yield* openEditor(admin);
                }
                const input = admin.type(adminId === 9418 ? '20:15' : '🔴 Andriy, Bohdan, Stranger\n🔵 Dmytro, Yevhen, Zakhar');
                const key = eq(processedUpdate.updateId, updates.current);
                yield* db.execute(
                    sql`alter table comms.processed_update add constraint keep_reply check (done_at is null or typed_reply is not null) not valid`
                );
                const failed = yield* Effect.exit(input).pipe(
                    Effect.ensuring(db.execute(sql`alter table comms.processed_update drop constraint keep_reply`).pipe(Effect.orDie))
                );
                expect(failed._tag).toBe('Failure');
                const [live] = yield* db
                    .select()
                    .from(adminState)
                    .where(eq(adminState.tgUserId, BigInt(adminId)));
                expect(live?.messageId).toBe(admin.screen().id);
                const [before] = yield* db
                    .update(processedUpdate)
                    .set({ at: new Date(0) })
                    .where(key)
                    .returning();
                expect(before?.typedReply).toBeTruthy();
                const start = recorder.calls.length;
                yield* input;
                expect(recorder.calls.slice(start)).toEqual([]);
                expect(yield* db.select().from(processedUpdate).where(key)).toMatchObject([{ attempts: 2, typedReply: null }]);
            }
        })
    );

    it.effect('confirms a typed limit with promotions after the send response is lost', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, vote, chatId } = yield* listGame(recorder, 9420, 2);
            for (const [index, name] of ['A', 'B', 'C', 'D'].entries()) {
                yield* vote(index + 1, name);
            }
            yield* admin.tap('👥 Ліміт');
            const { screen, failure } = yield* loseAnswer(recorder, admin.type('4'));
            expect(failure).toMatchObject({ isUncertain: true });
            yield* admin.tapOn(screen, 'Так, до 4 місць');
            expect(admin.screen().text).toContain('C і D у складі');
            expect(recorder.calls.filter(call => call.payload.chat_id === chatId && String(call.payload.text).includes('🎉'))).toHaveLength(
                1
            );
        })
    );

    it.effect('keeps the newer paste on retry and answers the older button with a stale notice', () =>
        recordTelegram(function* ({ recorder }) {
            const { sessionId } = yield* teamsGame('typed-older-paste', { groupChatId: -9421, adminId: 9421, players: 8 });
            const admin = conversation(recorder, 9421);
            yield* openEditor(admin);
            const first = admin.type('🔴 Andriy, Bohdan, Stranger\n🔵 Dmytro, Yevhen, Zakhar');
            const old = yield* refuse(recorder, first);
            yield* admin.type('🔴 Andriy, Bohdan, Visitor\n🔵 Dmytro, Yevhen, Zakhar');
            const latest = admin.screen();
            expect(latest.text).toContain('Visitor');
            const start = recorder.calls.length;
            yield* first;
            expect(recorder.calls.slice(start)).toEqual([]);
            const label = 'Додати як гостей';
            yield* admin.tapOn({ id: 3303, text: String(old.text), buttons: old.buttons }, label);
            expect(recorder.calls.at(-1)?.payload.text).toBe('Екран застарів');
            expect(yield* guestSignups(sessionId)).toEqual([]);
            yield* admin.tapOn(latest, label);
            const guests = yield* guestSignups(sessionId);
            expect(guests).toHaveLength(1);
            const db = yield* DbService;
            const [added] = yield* db
                .select()
                .from(person)
                .where(eq(person.id, requiredId(guests[0]?.id)));
            expect(added?.displayName).toContain('Visitor');
            expect(admin.tidy().oversized).toEqual([]);
        })
    );
});
