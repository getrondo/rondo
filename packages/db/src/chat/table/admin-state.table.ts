import { bigint, integer, text, jsonb, uuid } from 'drizzle-orm/pg-core';

import { instant } from '../../@generic/util/instant.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { comms } from '../constant/comms.constant.ts';

export const adminState = comms.table('admin_state', {
    tgUserId: bigint('tg_user_id', { mode: 'bigint' }).primaryKey(),
    communityId: requiredRef('community_id', () => community.id),
    messageId: bigint('message_id', { mode: 'number' }),
    mutedOffers: uuid('muted_offers').array().notNull().default([]),
    revision: integer('revision').notNull().default(0),
    awaiting: text('awaiting'),
    draft: jsonb('draft').notNull().default({}),
    expiresAt: instant('expires_at').notNull()
});
