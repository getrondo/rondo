import { expect, layer } from '@effect/vitest';
import { markPaid } from '@rondo/core/payments/game-payment';
import { createSession } from '@rondo/core/sessions/session.service';
import { gamePayment, payee } from '@rondo/db/schema/finance.schema';
import { auditLog } from '@rondo/db/schema/platform.schema';
import { attendance, session, signup } from '@rondo/db/schema/scheduling.schema';
import { Db } from '@rondo/db/service/db.service';
import { makeRecorder } from '@rondo/telegram/testing/recording-telegram.layer';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { toShortId } from '../src/utils/to-short-id.util';

import { conversation, labelsOf } from './support/conversation';
import { fakeCard, fakeIban, seedPayments } from './support/payments';
import { grantOrganizer } from './support/season';
import { teamsGame } from './support/teams-game';
import { adminNumbered, menuTestLayer } from './support/test-layer';

const recorder = makeRecorder();

const playerOf = (id: number, firstName: string, languageCode = 'uk') => ({
    id,
    is_bot: false as const,
    first_name: firstName,
    language_code: languageCode
});

const paymentsOf = (sessionId: string) => Db.use(db => db.select().from(gamePayment).where(eq(gamePayment.sessionId, sessionId)));

const sentTo = (chatId: number) =>
    recorder.calls
        .filter(call => call.payload.chat_id === chatId && (call.method === 'sendMessage' || call.method === 'editMessageText'))
        .map(call => String(call.payload.text))
        .join('\n');

layer(menuTestLayer(recorder), { timeout: 60_000, excludeTestServices: true })('payments in private chat', it => {
    it.effect('opens the payment of a game from the start link, shows the SEPA details and records the claim', () =>
        Effect.gen(function* () {
            const { communityId, sessionId } = yield* teamsGame('pay-claim', { groupChatId: -4001, adminId: 401, players: 3, keepers: 1 });
            yield* seedPayments(communityId, { payee: true });
            const player = conversation(recorder, playerOf(40_101, 'Bohdan'));
            yield* player.type(`/start pay_${toShortId(sessionId)}`);
            const opened = player.screen();
            yield* player.tap('✅ Я оплатив');
            const claimed = player.screen();
            const toast = recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload;
            const stored = yield* paymentsOf(sessionId);
            yield* player.tap('↩️ Скасувати');

            expect(opened.text).toContain('Ціна гри: <b>10 €</b>');
            expect(opened.text).not.toContain('До сплати');
            expect(opened.text).toContain('🏦 <b>Переказ з банку Австрії / ЄС</b>');
            expect(opened.text).toContain('Отримувач: <code>Max Mustermann</code>');
            expect(opened.text).toContain('IBAN: <code>AT61 1904 3002 3457 3201</code>');
            expect(opened.text).toContain('Призначення: <code>Fussball 27.11 Bohdan</code>');
            expect(opened.text).toContain('⚡ Обери миттєвий переказ (SEPA Instant).');
            expect(opened.text).toContain('💵 Або готівкою на полі.');
            expect(opened.text).not.toContain('BIC');
            expect(labelsOf(opened)).toEqual(['✅ Я оплатив']);
            expect(claimed.text).toContain('IBAN: <code>AT61 1904 3002 3457 3201</code>');
            expect(claimed.text.endsWith('⏳ <b>Позначено.</b> Організатор підтвердить.')).toBe(true);
            expect(claimed.text).not.toContain('готівкою');
            expect(labelsOf(claimed)).toEqual(['↩️ Скасувати']);
            expect(String(toast?.text)).toBe('✅ Записав');
            expect(stored).toMatchObject([{ status: 'claimed', amountCents: 1000 }]);
            expect(yield* paymentsOf(sessionId)).toEqual([]);
            expect(player.screen().text).toContain('Ціна гри');
            expect(player.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('shows the Ukrainian card line only when the organizer set one, and the gk price for a keeper', () =>
        Effect.gen(function* () {
            const plain = yield* teamsGame('pay-no-card', { groupChatId: -4002, adminId: 402, players: 2, keepers: 1 });
            yield* seedPayments(plain.communityId, { payee: true });
            const withCard = yield* teamsGame('pay-card', { groupChatId: -4003, adminId: 403, players: 2 });
            yield* seedPayments(withCard.communityId, { payee: true, card: true });
            const keeper = conversation(recorder, playerOf(40_200, 'Andriy'));
            const field = conversation(recorder, playerOf(40_301, 'Bohdan'));
            yield* keeper.type(`/start pay_${toShortId(plain.sessionId)}`);
            const withoutCard = keeper.screen();
            yield* field.type(`/start pay_${toShortId(withCard.sessionId)}`);
            const offered = field.screen();
            yield* field.tap('✅ Я оплатив');

            expect(withoutCard.text).not.toContain('🇺🇦');
            expect(withoutCard.text).toContain('Ціна гри: <b>5 €</b> (воротар)');
            expect(offered.text).toContain('🇺🇦 Або на картку: <code>4111 1111 1111 1111</code> · Test Holder');
            expect(field.screen().text).not.toContain('4111');
        })
    );

    it.effect('refuses the payment details to someone who is not in the game and to a link of a cancelled game', () =>
        Effect.gen(function* () {
            const db = yield* Db;
            const open = yield* teamsGame('pay-stranger', { groupChatId: -4004, adminId: 404, players: 2 });
            yield* seedPayments(open.communityId, { payee: true });
            const cancelled = yield* teamsGame('pay-cancelled', { groupChatId: -4005, adminId: 405, players: 2 });
            yield* seedPayments(cancelled.communityId, { payee: true });
            yield* db.update(session).set({ status: 'cancelled' }).where(eq(session.id, cancelled.sessionId));
            const stranger = conversation(recorder, playerOf(40_999, 'Stranger'));
            const late = conversation(recorder, playerOf(40_500, 'Andriy'));
            yield* stranger.type(`/start pay_${toShortId(open.sessionId)}`);
            const refused = stranger.screen();
            yield* stranger.press(`p:o:${toShortId(open.sessionId)}`);
            yield* stranger.press(`p:c:${toShortId(open.sessionId)}`);
            yield* late.type(`/start pay_${toShortId(cancelled.sessionId)}`);
            yield* late.press(`p:c:${toShortId(cancelled.sessionId)}`);

            expect(refused.text).toBe('Тебе немає у складі цієї гри. Якщо ти грав, напиши організатору.');
            expect(sentTo(40_999)).not.toContain('AT61');
            expect(sentTo(40_500)).not.toContain('AT61');
            expect(late.screen().text).toBe('Гру скасовано, платити не треба.');
            expect(yield* paymentsOf(open.sessionId)).toEqual([]);
            expect(yield* paymentsOf(cancelled.sessionId)).toEqual([]);
        })
    );

    it.effect('shows the organizer who paid and who did not, and marks or unmarks a player with one tap', () =>
        Effect.gen(function* () {
            const { communityId, sessionId } = yield* teamsGame('pay-board', { groupChatId: -4006, adminId: 406, players: 3, keepers: 1 });
            yield* seedPayments(communityId, { payee: true });
            const player = conversation(recorder, playerOf(40_601, 'Bohdan'));
            const admin = conversation(recorder, adminNumbered(406));
            yield* player.type(`/start pay_${toShortId(sessionId)}`);
            yield* player.tap('✅ Я оплатив');
            yield* admin.type('/menu');
            yield* admin.press(`m:g:${toShortId(sessionId)}`);
            const card = labelsOf(admin.screen());
            yield* admin.tap('💶 Оплата 0/3');
            const board = admin.screen();
            yield* admin.tap('⏳ Bohdan');
            const marked = admin.screen();
            const markedToast = recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload;
            yield* admin.tap('⬜ Vasyl');
            const both = admin.screen();
            yield* admin.tap('✅ Bohdan');
            const unmarked = admin.screen();
            const unmarkedToast = recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload;
            yield* player.press(`p:o:${toShortId(sessionId)}`);

            expect(card).toContain('💶 Оплата 0/3');
            expect(board.text).toContain('💶 <b>Оплата · Пт 27.11 19:00');
            expect(board.text).toContain('Оплатили <b>0 з 3</b> · 0 € з 25 €');
            expect(board.text).toContain('⬜ <b>Не оплатили:</b> Andriy 🧤, Vasyl');
            expect(board.text).toContain('⏳ <b>Кажуть, що переказали:</b> Bohdan');
            expect(board.text).not.toContain('✅ <b>Оплатили:</b>');
            expect(board.text).toContain('Натисни на гравця, щоб позначити оплату або зняти її.');
            expect(board.text).not.toContain('— гравець каже');
            expect(labelsOf(board)).toEqual(['⬜ Andriy 🧤', '⏳ Bohdan', '⬜ Vasyl', '⬅️ Назад', '🏠 Меню']);
            expect(marked.text).toContain('Оплатили <b>1 з 3</b> · 10 € з 25 €');
            expect(marked.text).toContain('✅ <b>Оплатили:</b> Bohdan');
            expect(marked.text).not.toContain('Кажуть');
            expect(String(markedToast?.text)).toBe('✅ Bohdan — оплачено');
            expect(both.text).toContain('✅ <b>Оплатили:</b> Bohdan, Vasyl');
            expect(both.text).toContain('Оплатили <b>2 з 3</b> · 20 € з 25 €');
            expect(unmarked.text).toContain('⬜ <b>Не оплатили:</b> Andriy 🧤, Bohdan');
            expect(unmarked.text).toContain('✅ <b>Оплатили:</b> Vasyl');
            expect(String(unmarkedToast?.text)).toBe('↩️ Bohdan — знято');
            expect(player.screen().text).toContain('Ціна гри');
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('shows the player the confirmed screen once the organizer marked the payment', () =>
        Effect.gen(function* () {
            const { communityId, sessionId, people } = yield* teamsGame('pay-confirmed', { groupChatId: -4013, adminId: 414, players: 2 });
            yield* seedPayments(communityId, { payee: true, card: true });
            const player = conversation(recorder, playerOf(41_400, 'Andriy'));
            const admin = conversation(recorder, adminNumbered(414));
            yield* player.type(`/start pay_${toShortId(sessionId)}`);
            yield* admin.press(`f:y:${toShortId(sessionId)}:${toShortId(people[0] ?? '')}:0`);
            yield* player.press(`p:o:${toShortId(sessionId)}`);
            yield* player.press(`p:c:${toShortId(sessionId)}`);
            const toast = recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload;

            expect(player.screen().text).toBe('💶 <b>Пт 27.11 19:00 · North Arena</b>\n✅ Оплату підтверджено. Дякуємо!');
            expect(labelsOf(player.screen())).toEqual([]);
            expect(String(toast?.text)).toBe('Оплату вже підтверджено. Якщо щось не так, напиши організатору.');
            expect(yield* paymentsOf(sessionId)).toMatchObject([{ status: 'confirmed' }]);
        })
    );

    it.effect('lets only the approver change payment details, refuses a wrong IBAN or card and keeps them away from the assistant', () =>
        Effect.gen(function* () {
            const db = yield* Db;
            const { communityId } = yield* teamsGame('pay-details', { groupChatId: -4007, adminId: 407, players: 2 });
            yield* seedPayments(communityId);
            yield* grantOrganizer(communityId, 408);
            const approver = conversation(recorder, adminNumbered(407));
            const helper = conversation(recorder, adminNumbered(408));
            yield* approver.type('/pay');
            yield* approver.tap('💳 Реквізити');
            const empty = approver.screen();
            yield* approver.tap('✏️ IBAN');
            yield* approver.type('AT61 1904 3002 3457 3202');
            const badIban = approver.screen();
            yield* approver.type('at61 1904 3002 3457 3201');
            const savedIban = approver.screen();
            yield* approver.tap('✏️ Отримувач');
            yield* approver.type('Max Mustermann');
            yield* approver.tap('✏️ Картка UA');
            yield* approver.type('4111 1111 1111 1112 Test Holder');
            const badCard = approver.screen();
            yield* approver.type(`${fakeCard} Test Holder`);
            const savedCard = approver.screen();
            yield* helper.type('/pay');
            yield* helper.tap('💳 Реквізити');
            const seen = helper.screen();
            yield* helper.press('f:e:i');
            const refusal = recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload;
            const typing = recorder.calls.filter(call => call.method === 'sendChatAction').length;
            yield* approver.type(`мій iban ${fakeIban}`);
            const [stored] = yield* db.select().from(payee).where(eq(payee.communityId, communityId));
            const log = JSON.stringify(yield* db.select().from(auditLog).where(eq(auditLog.communityId, communityId)));

            expect(empty.text).toContain('Ще не задано.');
            expect(badIban.text).toContain('⚠️ Це не схоже на правильний IBAN');
            expect(savedIban.text).toContain('✅ Збережено.');
            expect(savedIban.text).toContain('IBAN: <code>AT61 1904 3002 3457 3201</code>');
            expect(badCard.text).toContain('⚠️ Номер картки не проходить перевірку');
            expect(savedCard.text).toContain('Картка UA: <code>4111 1111 1111 1111</code>, Test Holder');
            expect(labelsOf(savedCard)).toEqual(['✏️ Отримувач', '✏️ IBAN', '✏️ Картка UA', '🗑 Картка UA', '⬅️ Назад', '🏠 Меню']);
            expect(savedCard.text).not.toContain('BIC');
            expect(stored).toMatchObject({
                iban: fakeIban,
                recipientName: 'Max Mustermann',
                cardNumber: fakeCard,
                cardHolder: 'Test Holder'
            });
            expect(seen.text).toContain('Картка UA: <code>•••• 1111</code>, Test Holder');
            expect(seen.text).toContain('Реквізити змінює тільки організатор');
            expect(labelsOf(seen)).toEqual(['⬅️ Назад', '🏠 Меню']);
            expect(String(refusal?.text)).toBe('Реквізити змінює тільки організатор');
            expect(approver.screen().text).toBe('Реквізити не пиши просто в чат: відкрий /pay → 💳 Реквізити.');
            expect(recorder.calls.filter(call => call.method === 'sendChatAction')).toHaveLength(typing);
            expect(log).toContain('payee_changed');
            expect(log).not.toContain(fakeIban);
            expect(log).not.toContain(fakeCard);
        })
    );

    it.effect('opens /pay at once with one game, lists several, and leaves a plain /start as it was', () =>
        Effect.gen(function* () {
            const { communityId, sessionId, people } = yield* teamsGame('pay-list', { groupChatId: -4008, adminId: 409, players: 2 });
            yield* seedPayments(communityId, { payee: true });
            const player = conversation(recorder, playerOf(40_900, 'Andriy'));
            const member = conversation(recorder, playerOf(777_001, 'Member', 'ru'));
            yield* player.type('/start');
            const started = player.screen();
            const startedKeyboard = labelsOf(started);
            yield* player.type('/pay');
            const single = player.screen();
            const second = yield* createSession({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-11-30',
                localTime: '19:00',
                venueId: null,
                capacityMax: 22,
                title: null,
                actorPersonId: null
            });
            yield* Db.use(db => db.insert(signup).values({ sessionId: second, personId: people[0] ?? '', status: 'in' }));
            yield* player.type('/pay');
            const listed = player.screen();
            yield* player.tap('⬜ Пт 27.11 19:00 · 10 €');
            const opened = player.screen();
            yield* player.tap('⬅️ Усі оплати');
            yield* player.type('/start');
            yield* member.type('/start');
            const greeting = member.screen().text;
            yield* member.type('/pay');

            expect(started.text).toBe('Привіт! Я Rondo, бот футбольної спільноти. Поки що я працюю з адміністраторами.');
            expect(startedKeyboard).toEqual([]);
            expect(single.text).toContain('Ціна гри: <b>10 €</b>');
            expect(labelsOf(single)).toEqual(['✅ Я оплатив']);
            expect(listed.text).toContain('Обери гру:');
            expect(labelsOf(listed)).toHaveLength(2);
            expect(opened.text).toContain('Ціна гри: <b>10 €</b>');
            expect(labelsOf(opened)).toEqual(['✅ Я оплатив', '⬅️ Усі оплати']);
            expect(player.screen().text).toBe('Привіт! Я Rondo, бот футбольної спільноти. Поки що я працюю з адміністраторами.');
            expect(sessionId).not.toBe(second);
            expect(greeting).toContain('Пока я работаю с администраторами');
            expect(member.screen().text).toBe('Сейчас ничего оплачивать не нужно.');
        })
    );

    it.effect('opens /pay at once on the one open game even when an older game is already paid', () =>
        Effect.gen(function* () {
            const { communityId, sessionId, people } = yield* teamsGame('pay-older', { groupChatId: -4014, adminId: 416, players: 2 });
            yield* seedPayments(communityId, { payee: true });
            const older = yield* createSession({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-11-25',
                localTime: '19:00',
                venueId: null,
                capacityMax: 22,
                title: null,
                actorPersonId: null
            });
            yield* Db.use(db => db.insert(signup).values({ sessionId: older, personId: people[0] ?? '', status: 'in' }));
            yield* markPaid({ communityId, sessionId: older, personId: people[0] ?? '', actorPersonId: null }, 1000);
            const player = conversation(recorder, playerOf(41_600, 'Andriy'));
            yield* player.type('/pay');

            expect(player.screen().text).toContain('Пт 27.11 19:00');
            expect(player.screen().text).toContain('Ціна гри: <b>10 €</b>');
            expect(labelsOf(player.screen())).toEqual(['✅ Я оплатив', '⬅️ Усі оплати']);
            expect(sessionId).not.toBe(older);
        })
    );

    it.effect('shows no payment button while the community has neither prices nor details', () =>
        Effect.gen(function* () {
            const { communityId, sessionId } = yield* teamsGame('pay-hidden', { groupChatId: -4009, adminId: 410, players: 2 });
            const admin = conversation(recorder, adminNumbered(410));
            yield* admin.type('/menu');
            const homeBefore = labelsOf(admin.screen());
            yield* admin.press(`m:g:${toShortId(sessionId)}`);
            const cardBefore = labelsOf(admin.screen());
            yield* seedPayments(communityId);
            yield* admin.type('/menu');
            const homeAfter = labelsOf(admin.screen());
            yield* admin.press(`m:g:${toShortId(sessionId)}`);
            const cardAfter = labelsOf(admin.screen());

            expect(homeBefore).not.toContain('💶 Оплата');
            expect(cardBefore).not.toContain('💶 Оплата 0/2');
            expect(homeAfter).toContain('💶 Оплата');
            expect(cardAfter).toContain('💶 Оплата 0/2');
            expect(cardAfter.indexOf('💶 Оплата 0/2')).toBe(cardAfter.length - 3);
        })
    );
    it.effect('leaves the payee prompt for good when Back is tapped after a refused value', () =>
        Effect.gen(function* () {
            const db = yield* Db;
            const { communityId } = yield* teamsGame('pay-prompt', { groupChatId: -4010, adminId: 411, players: 2 });
            yield* seedPayments(communityId);
            const approver = conversation(recorder, adminNumbered(411));
            yield* approver.type('/pay');
            yield* approver.tap('💳 Реквізити');
            yield* approver.tap('✏️ IBAN');
            const prompt = approver.screen();
            yield* approver.type('AT61 1904 3002 3457 3202');
            const refused = approver.screen();
            const cleared = recorder.calls.findLast(call => call.method === 'editMessageReplyMarkup')?.payload;
            yield* approver.tap('⬅️ Назад');
            yield* approver.type('hello');

            expect(refused.text).toContain('⚠️ Це не схоже на правильний IBAN');
            expect(cleared).toMatchObject({ message_id: prompt.id, reply_markup: { inline_keyboard: [] } });
            expect(approver.screen().text).not.toContain('IBAN');
            expect(yield* db.select().from(payee).where(eq(payee.communityId, communityId))).toEqual([]);
        })
    );

    it.effect('keeps the board right when a button is tapped twice, from a stale screen or by two organizers', () =>
        Effect.gen(function* () {
            const { communityId, sessionId, people } = yield* teamsGame('pay-twice', { groupChatId: -4011, adminId: 412, players: 2 });
            yield* seedPayments(communityId, { payee: true });
            yield* grantOrganizer(communityId, 415);
            const player = conversation(recorder, playerOf(41_200, 'Andriy'));
            const admin = conversation(recorder, adminNumbered(412));
            const other = conversation(recorder, adminNumbered(415));
            const target = `${toShortId(sessionId)}:${toShortId(people[0] ?? '')}:0`;
            yield* player.type(`/start pay_${toShortId(sessionId)}`);
            yield* player.tap('✅ Я оплатив');
            yield* admin.press(`f:y:${target}`);
            yield* other.press(`f:y:${target}`);
            yield* admin.press(`f:y:${target}`);
            const confirmed = yield* paymentsOf(sessionId);
            yield* other.press(`f:n:${target}`);
            yield* admin.press(`f:n:${target}`);
            const cleared = yield* paymentsOf(sessionId);
            yield* player.press(`p:c:${toShortId(sessionId)}`);
            yield* admin.press(`f:n:${target}`);

            expect(confirmed).toMatchObject([{ status: 'confirmed', amountCents: 1000 }]);
            expect(cleared).toEqual([]);
            expect(yield* paymentsOf(sessionId)).toEqual([]);
        })
    );

    it.effect('shows the list, not a refusal, when the player is off the board after taking the claim back', () =>
        Effect.gen(function* () {
            const db = yield* Db;
            const { communityId, sessionId, people } = yield* teamsGame('pay-withdraw-off', {
                groupChatId: -4012,
                adminId: 413,
                players: 2
            });
            yield* seedPayments(communityId, { payee: true });
            const player = conversation(recorder, playerOf(41_300, 'Andriy'));
            yield* player.type(`/start pay_${toShortId(sessionId)}`);
            yield* player.tap('✅ Я оплатив');
            yield* db.insert(attendance).values({ sessionId, personId: people[0] ?? '', outcome: 'no_show', source: 'manual' });
            yield* player.tap('↩️ Скасувати');

            expect(player.screen().text).toBe('Зараз нічого оплачувати не треба.');
        })
    );
});
