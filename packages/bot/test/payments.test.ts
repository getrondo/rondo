import { expect, layer } from '@effect/vitest';
import { gamePayment, payee } from '@rondo/db/schema/finance.schema';
import { auditLog } from '@rondo/db/schema/platform.schema';
import { attendance, session } from '@rondo/db/schema/scheduling.schema';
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
            yield* player.tap('🏦 SEPA');
            const sepa = player.screen();
            yield* player.tap('✅ Я оплатив');
            const claimed = player.screen();
            const stored = yield* paymentsOf(sessionId);
            yield* player.tap('↩️ Я ще не оплатив');

            expect(opened.text).toContain('До сплати: <b>10 €</b>');
            expect(labelsOf(opened)).toEqual(['🏦 SEPA — банк Австрії або ЄС', '⬅️ Усі оплати']);
            expect(sepa.text).toContain('Отримувач: <code>Max Mustermann</code>');
            expect(sepa.text).toContain('IBAN: <code>AT61 1904 3002 3457 3201</code>');
            expect(sepa.text).toContain('BIC: <code>BKAUATWW</code>');
            expect(sepa.text).toContain('Сума: <code>10.00</code> €');
            expect(sepa.text).toContain('Призначення: <code>Fussball 27.11 Bohdan</code>');
            expect(claimed.text).toContain('⏳ Ти позначив оплату (SEPA)');
            expect(stored).toMatchObject([{ method: 'sepa', status: 'claimed', amountCents: 1000 }]);
            expect(yield* paymentsOf(sessionId)).toEqual([]);
            expect(player.screen().text).toContain('Як платиш?');
            expect(player.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('shows the Ukrainian card only when the organizer set one and sends the QR as a photo', () =>
        Effect.gen(function* () {
            const plain = yield* teamsGame('pay-no-card', { groupChatId: -4002, adminId: 402, players: 2 });
            yield* seedPayments(plain.communityId, { payee: true });
            const withCard = yield* teamsGame('pay-card', { groupChatId: -4003, adminId: 403, players: 2 });
            yield* seedPayments(withCard.communityId, { payee: true, card: true });
            const first = conversation(recorder, playerOf(40_200, 'Andriy'));
            const second = conversation(recorder, playerOf(40_300, 'Andriy'));
            yield* first.type(`/start pay_${toShortId(plain.sessionId)}`);
            const withoutCard = labelsOf(first.screen());
            yield* first.tap('🏦 SEPA');
            const sepaMessage = first.screen().id;
            yield* first.tap('📷 QR-код для банку');
            const photo = recorder.calls.findLast(call => call.method === 'sendPhoto');
            const cleared = recorder.calls.findLast(call => call.method === 'editMessageReplyMarkup');
            yield* second.type(`/start pay_${toShortId(withCard.sessionId)}`);
            const offered = labelsOf(second.screen());
            yield* second.tap('🇺🇦 Українська картка');
            const card = second.screen();
            yield* second.tap('✅ Я оплатив');

            expect(withoutCard).not.toContain('🇺🇦 Українська картка');
            expect(photo?.payload).toMatchObject({ chat_id: 40_200, parse_mode: 'HTML' });
            expect(String(photo?.payload.caption)).toContain('Відскануй у застосунку банку');
            expect(cleared?.payload).toMatchObject({ chat_id: 40_200, message_id: sepaMessage });
            expect(first.screen().text).toContain('SEPA-переказ');
            expect(first.screen().id).not.toBe(sepaMessage);
            expect(offered).toContain('🇺🇦 Українська картка');
            expect(card.text).toContain(`Картка: <code>4111 1111 1111 1111</code>`);
            expect(card.text).toContain('Власник: Test Holder');
            expect(card.text).toContain('Сума: 10 €, у гривнях');
            expect((yield* paymentsOf(withCard.sessionId))[0]?.method).toBe('ua_card');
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
            yield* stranger.press(`p:s:${toShortId(open.sessionId)}`);
            yield* stranger.press(`p:c:${toShortId(open.sessionId)}:s`);
            yield* late.type(`/start pay_${toShortId(cancelled.sessionId)}`);
            yield* late.press(`p:s:${toShortId(cancelled.sessionId)}`);

            expect(refused.text).toBe('Тебе немає у складі цієї гри. Якщо ти грав, напиши організатору.');
            expect(sentTo(40_999)).not.toContain('AT61');
            expect(sentTo(40_500)).not.toContain('AT61');
            expect(late.screen().text).toBe('Гру скасовано, платити не треба.');
            expect(yield* paymentsOf(open.sessionId)).toEqual([]);
            expect(yield* paymentsOf(cancelled.sessionId)).toEqual([]);
        })
    );

    it.effect('shows the organizer the board with totals and lets him confirm, take cash and clear', () =>
        Effect.gen(function* () {
            const { communityId, sessionId } = yield* teamsGame('pay-board', { groupChatId: -4006, adminId: 406, players: 3, keepers: 1 });
            yield* seedPayments(communityId, { payee: true });
            const player = conversation(recorder, playerOf(40_601, 'Bohdan'));
            const admin = conversation(recorder, adminNumbered(406));
            yield* player.type(`/start pay_${toShortId(sessionId)}`);
            yield* player.tap('🏦 SEPA');
            yield* player.tap('✅ Я оплатив');
            yield* admin.type('/pay');
            const home = admin.screen();
            yield* admin.tap('💶 Пт 27.11 19:00 · North Arena');
            const board = admin.screen();
            yield* admin.tap('Bohdan');
            const person = admin.screen();
            yield* admin.tap('✅ Підтвердити');
            const confirmed = admin.screen();
            yield* admin.tap('Vasyl');
            yield* admin.tap('💵 Готівку отримано');
            const cash = admin.screen();
            yield* admin.tap('Vasyl');
            yield* admin.tap('↩️ Не оплачено');
            const cleared = admin.screen();
            yield* player.press(`p:o:${toShortId(sessionId)}`);

            expect(home.text).toContain('Оплата');
            expect(board.text).toContain('Ціна: 10 € поле · 5 € воротар');
            expect(board.text).toContain('Очікуємо 25 € · заявлено 10 € · підтверджено 0 €');
            expect(board.text).toContain('2. ⏳ Bohdan — 10 € · SEPA');
            expect(board.text).toContain('1. ⬜ Andriy — 5 € · 🧤');
            expect(labelsOf(person)).toEqual(['✅ Підтвердити', '💵 Готівку отримано', '↩️ Не оплачено', '⬅️ Назад']);
            expect(confirmed.text).toContain('2. ✅ Bohdan — 10 € · SEPA');
            expect(confirmed.text).toContain('підтверджено 10 €');
            expect(cash.text).toContain('3. 💵 Vasyl — 10 € · готівка');
            expect(cash.text).toContain('підтверджено 20 €');
            expect(cleared.text).toContain('3. ⬜ Vasyl');
            expect(cleared.text).toContain('підтверджено 10 €');
            expect(player.screen().text).toContain('✅ Оплату підтверджено.');
            expect(labelsOf(player.screen())).toEqual(['⬅️ Усі оплати']);
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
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

    it.effect('lists the games to pay on /start and /pay, and greets a member without games as before', () =>
        Effect.gen(function* () {
            const { communityId } = yield* teamsGame('pay-list', { groupChatId: -4008, adminId: 409, players: 2 });
            yield* seedPayments(communityId, { payee: true });
            const player = conversation(recorder, playerOf(40_900, 'Andriy'));
            const member = conversation(recorder, playerOf(777_001, 'Member', 'ru'));
            yield* player.type('/start');
            const started = player.screen();
            yield* player.type('/pay');
            const listed = player.screen();
            yield* player.tap('Пт 27.11 19:00');
            yield* member.type('/start');
            const greeting = member.screen().text;
            yield* member.type('/pay');

            expect(started.text).toContain('Обери гру:');
            expect(labelsOf(started)).toEqual(['⬜ Пт 27.11 19:00 · 10 €']);
            expect(listed.id).not.toBe(started.id);
            expect(player.screen().text).toContain('До сплати: <b>10 €</b>');
            expect(player.screen().text).toContain('Оплата · Пт 27.11');
            expect(greeting).toContain('Пока я работаю с администраторами');
            expect(member.screen().text).toBe('Сейчас ничего оплачивать не нужно.');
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
            expect(cardBefore).not.toContain('💶 Оплата');
            expect(homeAfter).toContain('💶 Оплата');
            expect(cardAfter).toContain('💶 Оплата');
            expect(cardAfter.indexOf('💶 Оплата')).toBe(cardAfter.length - 3);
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

    it.effect('keeps a confirmed payment when the organizer taps cash on it', () =>
        Effect.gen(function* () {
            const { communityId, sessionId, people } = yield* teamsGame('pay-cash-over', { groupChatId: -4011, adminId: 412, players: 2 });
            yield* seedPayments(communityId, { payee: true });
            const player = conversation(recorder, playerOf(41_200, 'Andriy'));
            const admin = conversation(recorder, adminNumbered(412));
            yield* player.type(`/start pay_${toShortId(sessionId)}`);
            yield* player.tap('🏦 SEPA');
            yield* player.tap('✅ Я оплатив');
            yield* admin.press(`f:c:${toShortId(sessionId)}:${toShortId(people[0] ?? '')}:0`);
            yield* admin.press(`f:k:${toShortId(sessionId)}:${toShortId(people[0] ?? '')}:0`);
            const toast = recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload;

            expect(String(toast?.text)).toBe('Екран застарів');
            expect(yield* paymentsOf(sessionId)).toMatchObject([{ method: 'sepa', status: 'confirmed' }]);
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
            yield* player.tap('🏦 SEPA');
            yield* player.tap('✅ Я оплатив');
            yield* db.insert(attendance).values({ sessionId, personId: people[0] ?? '', outcome: 'no_show', source: 'manual' });
            yield* player.tap('↩️ Я ще не оплатив');

            expect(player.screen().text).toBe('Зараз нічого оплачувати не треба.');
        })
    );
});
