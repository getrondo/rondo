import { sql } from 'drizzle-orm';
import { bigint, index, check } from 'drizzle-orm/pg-core';

import { id } from '../../@generic/util/id.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { finance } from '../constant/finance.constant.ts';

import { account } from './account.table.ts';
import { ledgerTxn } from './ledger-txn.table.ts';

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
