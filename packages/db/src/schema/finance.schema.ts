import { sql } from 'drizzle-orm';
import { bigint, check, index, pgSchema, text, uniqueIndex } from 'drizzle-orm/pg-core';

import { createdAt, daterange, id, instant, int4range, ref, requiredRef, updatedAt } from './columns';
import { person } from './identity.schema';
import { community } from './org.schema';
import { session } from './scheduling.schema';

export const finance = pgSchema('finance');

export const accountKindEnum = finance.enum('account_kind', [
    'player_receivable',
    'cash_box',
    'organizer_bank',
    'venue_payable',
    'income',
    'expense',
    'prize_fund'
]);
export const priceScopeEnum = finance.enum('price_scope', ['community', 'activity', 'series', 'venue', 'session']);
export const gamePaymentMethodEnum = finance.enum('game_payment_method', ['sepa', 'ua_card', 'cash']);
export const gamePaymentStatusEnum = finance.enum('game_payment_status', ['claimed', 'confirmed']);
export const priceAppliesToEnum = finance.enum('price_applies_to', ['field', 'gk', 'guest', 'hall_of_fame']);
export const txnKindEnum = finance.enum('txn_kind', [
    'session_fee',
    'late_cancel_fee',
    'no_show_fee',
    'payment',
    'venue_cost',
    'event_split',
    'prize',
    'adjustment'
]);

export const account = finance.table(
    'account',
    {
        id: id(),
        communityId: requiredRef('community_id', () => community.id),
        kind: accountKindEnum('kind').notNull(),
        personId: ref('person_id').references(() => person.id, { onDelete: 'restrict' }),
        name: text('name').notNull(),
        currency: text('currency').notNull().default('EUR'),
        createdAt: createdAt()
    },
    t => [uniqueIndex('account_person_kind_uq').on(t.communityId, t.kind, t.personId)]
);

export const priceRule = finance.table(
    'price_rule',
    {
        id: id(),
        communityId: requiredRef('community_id', () => community.id),
        scope: priceScopeEnum('scope').notNull(),
        scopeId: ref('scope_id'),
        appliesTo: priceAppliesToEnum('applies_to').notNull().default('field'),
        amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
        headcount: int4range('headcount'),
        valid: daterange('valid').notNull(),
        note: text('note'),
        createdAt: createdAt()
    },
    t => [check('price_rule_amount_ck', sql`${t.amountCents} >= 0`)]
);

export const ledgerTxn = finance.table(
    'ledger_txn',
    {
        id: id(),
        communityId: requiredRef('community_id', () => community.id),
        occurredAt: instant('occurred_at').notNull(),
        kind: txnKindEnum('kind').notNull(),
        sessionId: ref('session_id').references(() => session.id, { onDelete: 'set null' }),
        eventId: ref('event_id'),
        memo: text('memo'),
        createdBy: ref('created_by').references(() => person.id, { onDelete: 'set null' }),
        approvedBy: ref('approved_by').references(() => person.id, { onDelete: 'set null' }),
        reversesTxnId: ref('reverses_txn_id'),
        createdAt: createdAt()
    },
    t => [index('ledger_txn_session_idx').on(t.sessionId), index('ledger_txn_occurred_idx').on(t.communityId, t.occurredAt)]
);

export const ledgerEntry = finance.table(
    'ledger_entry',
    {
        id: id(),
        txnId: requiredRef('txn_id', () => ledgerTxn.id, 'restrict'),
        accountId: requiredRef('account_id', () => account.id, 'restrict'),
        amountCents: bigint('amount_cents', { mode: 'number' }).notNull()
    },
    t => [
        index('ledger_entry_account_idx').on(t.accountId),
        index('ledger_entry_txn_idx').on(t.txnId),
        check('ledger_entry_nonzero_ck', sql`${t.amountCents} <> 0`)
    ]
);

export const gamePayment = finance.table(
    'game_payment',
    {
        id: id(),
        communityId: requiredRef('community_id', () => community.id),
        sessionId: requiredRef('session_id', () => session.id),
        personId: requiredRef('person_id', () => person.id, 'restrict'),
        method: gamePaymentMethodEnum('method').notNull(),
        status: gamePaymentStatusEnum('status').notNull(),
        amountCents: bigint('amount_cents', { mode: 'number' }),
        recordedBy: ref('recorded_by').references(() => person.id, { onDelete: 'set null' }),
        confirmedBy: ref('confirmed_by').references(() => person.id, { onDelete: 'set null' }),
        confirmedAt: instant('confirmed_at'),
        createdAt: createdAt(),
        updatedAt: updatedAt()
    },
    t => [
        uniqueIndex('game_payment_session_person_uq').on(t.sessionId, t.personId),
        check('game_payment_amount_ck', sql`${t.amountCents} is null or ${t.amountCents} >= 0`),
        check('game_payment_confirmed_ck', sql`(${t.status} = 'confirmed') = (${t.confirmedAt} is not null)`)
    ]
);

export const payee = finance.table(
    'payee',
    {
        communityId: ref('community_id')
            .primaryKey()
            .references(() => community.id, { onDelete: 'cascade' }),
        recipientName: text('recipient_name'),
        iban: text('iban'),
        bic: text('bic'),
        cardHolder: text('card_holder'),
        cardNumber: text('card_number'),
        updatedBy: ref('updated_by').references(() => person.id, { onDelete: 'set null' }),
        updatedAt: updatedAt()
    },
    t => [
        check('payee_iban_ck', sql`${t.iban} is null or ${t.iban} ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'`),
        check('payee_card_ck', sql`(${t.cardHolder} is null) = (${t.cardNumber} is null)`)
    ]
);
