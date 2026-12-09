import { expect, layer } from '@effect/vitest';
import { gamePayment, priceRule } from '@rondo/db/schema/finance.schema';
import { auditLog } from '@rondo/db/schema/platform.schema';
import { team, lineupEntry } from '@rondo/db/schema/play.schema';
import { attendance, signup } from '@rondo/db/schema/scheduling.schema';
import { Db } from '@rondo/db/service/db.service';
import { eq } from 'drizzle-orm';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Option from 'effect/Option';

import { syncMember } from '../src/identity/telegram-user';
import { expectedPayersOf } from '../src/payments/expected-payers';
import { claimPayment, clearPayment, confirmPayment, markCash, paymentsOf, withdrawClaim } from '../src/payments/game-payment';
import { savePayeeField } from '../src/payments/payee';
import {
    formatCard,
    formatIban,
    looksLikePaymentDetails,
    maskCard,
    parseBic,
    parseCard,
    parseIban,
    parseRecipientName
} from '../src/payments/payee-validation';
import { boardOf } from '../src/payments/payment-board';
import { pricesOf } from '../src/payments/price-of';
import { epcPayload, sepaReference } from '../src/payments/sepa-reference';
import { createSession } from '../src/sessions/session.service';
import { recordedTelegramDbLayer } from '../src/testing/recorded-telegram.layer';
import { seedCommunity, seedConfig } from '../src/testing/seed-community';

const iban = 'AT611904300234573201';
const card = '4111111111111111';

const seedPricedGames = Effect.fn('test.seedPricedGames')(function* (slug: string) {
    const db = yield* Db;
    const { communityId, venueIdByName } = yield* seedCommunity(seedConfig(slug));
    const venueId = venueIdByName.get('North Arena') ?? '';
    const base = { communityId, timezone: 'Europe/Vienna', localTime: '19:00', capacityMax: 22, title: null, actorPersonId: null };
    const plain = yield* createSession({ ...base, localDate: '2026-12-04', venueId: null });
    const atVenue = yield* createSession({ ...base, localDate: '2026-12-04', venueId });
    const rule = (scope: 'community' | 'venue', appliesTo: 'field' | 'gk', amountCents: number, scopeId?: string) => ({
        communityId,
        scope,
        scopeId,
        appliesTo,
        amountCents,
        valid: '[2026-01-01,)'
    });
    yield* db
        .insert(priceRule)
        .values([rule('community', 'field', 1000), rule('community', 'gk', 500), rule('venue', 'field', 1200, venueId)]);

    return { communityId, plain, atVenue };
});

const players = Effect.fn('test.players')(function* (communityId: string, base: number, count: number) {
    return yield* Effect.all(
        Array.from({ length: count }, (_unused, index) =>
            syncMember(communityId, { id: BigInt(base + index), firstName: `Payer${index + 1}` }, 'active')
        )
    );
});

layer(recordedTelegramDbLayer, { timeout: 60_000 })('game payments', it => {
    it.effect('validates an IBAN by mod 97, a BIC by shape and a card by Luhn', () =>
        Effect.sync(() => {
            expect(Option.getOrNull(parseIban('at61 1904 3002 3457 3201'))).toEqual(iban);
            expect(Option.getOrNull(parseIban('AT61 1904 3002 3457 3202'))).toBeNull();
            expect(Option.getOrNull(parseIban('AT61 1904 3002 3457 320100'))).toBeNull();
            expect(Option.getOrNull(parseIban('not an iban'))).toBeNull();
            expect(Option.getOrNull(parseBic('bkauatww'))).toEqual('BKAUATWW');
            expect(Option.getOrNull(parseBic('BKAUATWWXXX'))).toEqual('BKAUATWWXXX');
            expect(Option.getOrNull(parseBic('BKAUATW'))).toBeNull();
            expect(Option.getOrNull(parseCard('4111 1111 1111 1111 Test Holder'))).toEqual({ number: card, holder: 'Test Holder' });
            expect(Option.getOrNull(parseCard('4111 1111 1111 1112 Test Holder'))).toBeNull();
            expect(Option.getOrNull(parseCard('4111 1111 1111 1111'))).toBeNull();
            expect(Option.getOrNull(parseRecipientName(' Max   Mustermann '))).toEqual('Max Mustermann');
            expect(Option.getOrNull(parseRecipientName('M'))).toBeNull();
            expect(Option.getOrNull(parseRecipientName('Макс'))).toBeNull();
            expect(formatIban(iban)).toBe('AT61 1904 3002 3457 3201');
            expect(formatCard(card)).toBe('4111 1111 1111 1111');
            expect(maskCard(card)).toBe('•••• 1111');
            expect(looksLikePaymentDetails('мій iban AT61 1904 3002 3457 3201 дякую')).toBe(true);
            expect(looksLikePaymentDetails(`${card.slice(0, 4)}-${card.slice(4, 8)}-${card.slice(8, 12)}-${card.slice(12)} Test`)).toBe(
                true
            );
            expect(looksLikePaymentDetails('створи гру в пʼятницю о 19:30, 18 місць')).toBe(false);
        })
    );

    it.effect('builds the EPC payload and an ASCII reference from a Cyrillic name', () =>
        Effect.sync(() => {
            const reference = sepaReference('2026-12-04', 'Андрій Петренко');
            const payload = epcPayload({ name: 'Max Mustermann', iban, bic: 'BKAUATWW', amountCents: 1050, reference });
            const open = epcPayload({ name: 'Max Mustermann', iban, bic: null, amountCents: null, reference });

            expect(reference).toBe('Fussball 04.12 Andrii Petrenko');
            expect(sepaReference('2026-12-04', '🙂')).toBe('Fussball 04.12');
            expect(payload.split('\n')).toEqual([
                'BCD',
                '002',
                '1',
                'SCT',
                'BKAUATWW',
                'Max Mustermann',
                iban,
                'EUR10.50',
                '',
                '',
                'Fussball 04.12 Andrii Petrenko'
            ]);
            expect(open.split('\n').slice(4, 8)).toEqual(['', 'Max Mustermann', iban, '']);
            expect(Buffer.byteLength(payload)).toBeLessThanOrEqual(331);
        })
    );

    it.effect('resolves the price of a field player and a goalkeeper from the most specific rule', () =>
        Effect.gen(function* () {
            const { plain, atVenue } = yield* seedPricedGames('payments-prices');

            expect(yield* pricesOf(plain, 10)).toEqual({ field: 1000, gk: 500, guest: 1000 });
            expect(yield* pricesOf(atVenue, 10)).toEqual({ field: 1200, gk: 500, guest: 1200 });
        })
    );

    it.effect('lists the yes voters and the squad as expected payers, without no-shows', () =>
        Effect.gen(function* () {
            const db = yield* Db;
            const { communityId, plain } = yield* seedPricedGames('payments-expected');
            const [yes = '', keeper = '', maybe = '', squad = '', absent = '', both = ''] = yield* players(communityId, 91_000, 6);
            yield* db.insert(signup).values([
                { sessionId: plain, personId: yes, status: 'in' },
                { sessionId: plain, personId: keeper, status: 'in', role: 'gk' },
                { sessionId: plain, personId: maybe, status: 'maybe' },
                { sessionId: plain, personId: absent, status: 'in' },
                { sessionId: plain, personId: both, status: 'in' }
            ]);
            yield* db.insert(attendance).values({ sessionId: plain, personId: absent, outcome: 'no_show', source: 'manual' });
            yield* db.insert(team).values({ sessionId: plain, ordinal: 1, publishedAt: new Date('2026-12-04T17:00:00Z') });
            yield* db.insert(lineupEntry).values(
                [squad, both].map((personId, index) => ({
                    sessionId: plain,
                    messageId: 1,
                    teamOrdinal: 1,
                    position: index + 1,
                    personId,
                    resolvedBy: 'manual' as const
                }))
            );
            const payers = yield* expectedPayersOf(plain);
            const board = yield* boardOf(plain);

            expect(payers.map(payer => payer.personId).toSorted()).toEqual([yes, keeper, squad, both].toSorted());
            expect(board.totals).toEqual({ expected: 1000 + 500 + 1000 + 1000, claimed: 0, confirmed: 0 });
        })
    );

    it.effect('records one claim per player and game and lets the player take it back until it is confirmed', () =>
        Effect.gen(function* () {
            const db = yield* Db;
            const { communityId, plain } = yield* seedPricedGames('payments-claims');
            const [payer = ''] = yield* players(communityId, 92_000, 1);
            yield* db.insert(signup).values({ sessionId: plain, personId: payer, status: 'in' });
            const target = { communityId, sessionId: plain, personId: payer, actorPersonId: payer };
            const first = yield* claimPayment(target, { method: 'sepa', amountCents: 1000 });
            const again = yield* claimPayment(target, { method: 'ua_card', amountCents: 1000 });
            const stored = yield* paymentsOf(plain);
            const withdrawn = yield* withdrawClaim(target);
            const none = yield* withdrawClaim(target);
            yield* claimPayment(target, { method: 'sepa', amountCents: 1000 });
            yield* confirmPayment({ ...target, actorPersonId: null });
            const late = yield* claimPayment(target, { method: 'ua_card', amountCents: 900 });
            const kept = yield* withdrawClaim(target);

            expect(first?.status).toBe('claimed');
            expect(again?.method).toBe('ua_card');
            expect(stored).toHaveLength(1);
            expect([withdrawn, none, kept]).toEqual(['withdrawn', 'none', 'confirmed']);
            expect(late).toMatchObject({ status: 'confirmed', method: 'sepa', amountCents: 1000 });
            expect(yield* paymentsOf(plain)).toHaveLength(1);
        })
    );

    it.effect('confirms a claim, marks cash and clears it, and the audit log carries no payment details', () =>
        Effect.gen(function* () {
            const db = yield* Db;
            const { communityId, plain } = yield* seedPricedGames('payments-audit');
            const [claimer = '', cashier = ''] = yield* players(communityId, 93_000, 2);
            yield* db.insert(signup).values([
                { sessionId: plain, personId: claimer, status: 'in' },
                { sessionId: plain, personId: cashier, status: 'in' }
            ]);
            const target = (personId: string) => ({ communityId, sessionId: plain, personId, actorPersonId: claimer });
            yield* claimPayment(target(claimer), { method: 'sepa', amountCents: 1000 });
            const isConfirmed = yield* confirmPayment(target(claimer));
            const isConfirmedAgain = yield* confirmPayment(target(claimer));
            yield* markCash(target(cashier), 1000);
            const board = yield* boardOf(plain);
            yield* clearPayment(target(cashier));
            yield* savePayeeField({ communityId, actorPersonId: claimer, change: { field: 'iban', value: iban } });
            yield* savePayeeField({
                communityId,
                actorPersonId: claimer,
                change: { field: 'card', value: { number: card, holder: 'Test Holder' } }
            });
            const audited = yield* db.select().from(auditLog).where(eq(auditLog.communityId, communityId));
            const log = JSON.stringify(audited);

            expect([isConfirmed, isConfirmedAgain]).toEqual([true, false]);
            expect(board.totals).toEqual({ expected: 2000, claimed: 0, confirmed: 2000 });
            expect(yield* db.select().from(gamePayment).where(eq(gamePayment.sessionId, plain))).toHaveLength(1);
            expect(
                audited
                    .map(entry => entry.action)
                    .filter(action => action !== 'session.create')
                    .toSorted()
            ).toEqual(
                ['payee_changed', 'payee_changed', 'payment_cash', 'payment_claimed', 'payment_cleared', 'payment_confirmed'].toSorted()
            );
            expect(log).not.toContain(iban);
            expect(log).not.toContain(card);
            expect(log).not.toContain('Test Holder');
        })
    );
    it.effect('keeps an IBAN and a card out of the error of a failed payee write', () =>
        Effect.gen(function* () {
            const { communityId } = yield* seedPricedGames('payments-failed-write');
            const failed = yield* Effect.exit(
                savePayeeField({ communityId, actorPersonId: null, change: { field: 'iban', value: 'ZZ-not-an-iban' } })
            );
            const failedCard = yield* Effect.exit(
                savePayeeField({
                    communityId: 'not-a-uuid',
                    actorPersonId: null,
                    change: { field: 'card', value: { number: card, holder: 'Test Holder' } }
                })
            );
            const shown = `${Cause.pretty(Exit.isFailure(failed) ? failed.cause : Cause.empty)}${JSON.stringify(failed)}${Cause.pretty(Exit.isFailure(failedCard) ? failedCard.cause : Cause.empty)}${JSON.stringify(failedCard)}`;

            expect([Exit.isFailure(failed), Exit.isFailure(failedCard)]).toEqual([true, true]);
            expect(shown).not.toContain('ZZ-not-an-iban');
            expect(shown).not.toContain(card);
            expect(shown).not.toContain('Test Holder');
        })
    );

    it.effect('does not take a sentence for an IBAN, and still finds one with or without spaces', () =>
        Effect.sync(() => {
            const sentences = [
                'add 14 players to Friday game at Donauinsel',
                'create a game on Friday at 19:30 for 18 players at Park Field',
                'move the Saturday game to Sunday, 20 places',
                'who played most this month and how many goals did Andriy score'
            ];

            expect(sentences.map(sentence => looksLikePaymentDetails(sentence))).toEqual([false, false, false, false]);
            expect(looksLikePaymentDetails('in21 players on field 123456')).toBe(false);
            expect(looksLikePaymentDetails('change AT61 1904 3002 3457 3202 to AT61 1904 3002 3457 3201')).toBe(true);
            expect(looksLikePaymentDetails('AT61 1904 3002 3457 3202\nAT61 1904 3002 3457 3201')).toBe(true);
            expect(looksLikePaymentDetails('Nr12 AT61 1904 3002 3457 3201')).toBe(true);
            expect(looksLikePaymentDetails('AT61 1904 3002  3457 3201')).toBe(true);
            expect(looksLikePaymentDetails('AT61 - 1904 - 3002 - 3457 - 3201')).toBe(true);
            expect(looksLikePaymentDetails(`pay to ${iban} please`)).toBe(true);
            expect(looksLikePaymentDetails('my iban is AT61 1904 3002 3457 3201, thanks')).toBe(true);
            expect(looksLikePaymentDetails('at61-1904-3002-3457-3201')).toBe(true);
        })
    );

    it.effect('keeps a confirmed payment when cash is marked over it', () =>
        Effect.gen(function* () {
            const db = yield* Db;
            const { communityId, plain } = yield* seedPricedGames('payments-cash-over');
            const [payer = ''] = yield* players(communityId, 94_000, 1);
            yield* db.insert(signup).values({ sessionId: plain, personId: payer, status: 'in' });
            const target = { communityId, sessionId: plain, personId: payer, actorPersonId: null };
            yield* claimPayment(target, { method: 'sepa', amountCents: 1000 });
            yield* confirmPayment(target);
            const isMarked = yield* markCash(target, 1000);

            expect(isMarked).toBe(false);
            expect(yield* paymentsOf(plain)).toMatchObject([{ method: 'sepa', status: 'confirmed' }]);
        })
    );

    it.effect('limits the EPC payload to 331 bytes by trimming the reference', () =>
        Effect.sync(() => {
            const reference = `Fussball 04.12 ${'x'.repeat(125)}`;
            const payload = epcPayload({ name: 'é'.repeat(70), iban, bic: 'BKAUATWW', amountCents: 1050, reference });
            const lines = payload.split('\n');

            expect(reference).toHaveLength(140);
            expect(Buffer.byteLength(payload)).toBeLessThanOrEqual(331);
            expect(lines[10]?.length).toBeGreaterThan(50);
            expect(reference.startsWith(lines[10] ?? '?')).toBe(true);
        })
    );
});
