import { bigint, text, jsonb, index } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { comms } from '../constant/comms.constant.ts';
import { pendingActionStatusEnum } from '../constant/pending-action-status-enum.constant.ts';
import { PendingActionStatusEnum } from '../enum/pending-action-status.enum.ts';

import type { ActionIdType } from '@rondo/contracts';

export const pendingAction = comms.table(
    'pending_action',
    {
        id: id().$type<ActionIdType>(),
        communityId: requiredRef('community_id', () => community.id),
        requestedByTgUserId: bigint('requested_by_tg_user_id', { mode: 'bigint' }).notNull(),
        approverTgUserId: bigint('approver_tg_user_id', { mode: 'bigint' }),
        kind: text('kind').notNull(),
        payload: jsonb('payload').notNull(),
        summary: text('summary').notNull(),
        status: pendingActionStatusEnum('status').notNull().default(PendingActionStatusEnum.PROPOSED),
        result: jsonb('result'),
        createdAt: createdAt(),
        expiresAt: instant('expires_at').notNull(),
        decidedAt: instant('decided_at')
    },
    t => [index('pending_action_status_idx').on(t.status, t.expiresAt)]
);
