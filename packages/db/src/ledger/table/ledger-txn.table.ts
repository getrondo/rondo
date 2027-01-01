import { uuid, text, index } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { person } from '../../person/table/person.table.ts';
import { session } from '../../session/table/session.table.ts';
import { finance } from '../constant/finance.constant.ts';
import { txnKindEnum } from '../constant/txn-kind-enum.constant.ts';

import type { LedgerTransactionIdType } from '@rondo/contracts';

export const ledgerTxn = finance.table(
    'ledger_txn',
    {
        id: id().$type<LedgerTransactionIdType>(),
        communityId: requiredRef('community_id', () => community.id),
        occurredAt: instant('occurred_at').notNull(),
        kind: enumColumn(txnKindEnum, 'kind').notNull(),
        sessionId: ref('session_id', () => session.id),
        eventId: uuid('event_id'),
        memo: text('memo'),
        createdBy: ref('created_by', () => person.id),
        approvedBy: ref('approved_by', () => person.id),
        reversesTxnId: uuid('reverses_txn_id').$type<LedgerTransactionIdType>(),
        createdAt: createdAt()
    },
    t => [index('ledger_txn_session_idx').on(t.sessionId), index('ledger_txn_occurred_idx').on(t.communityId, t.occurredAt)]
);
