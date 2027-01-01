import { bigint, integer, uuid } from 'drizzle-orm/pg-core';

import { instant } from '../../@generic/util/instant.util.ts';
import { comms } from '../constant/comms.constant.ts';

import type { SessionIdType } from '@rondo/contracts';

export const processedUpdate = comms.table('processed_update', {
    updateId: bigint('update_id', { mode: 'number' }).primaryKey(),
    attempts: integer('attempts').notNull().default(1),
    guestSessionId: uuid('guest_session_id').$type<SessionIdType>(),
    doneAt: instant('done_at'),
    at: instant('at').notNull().defaultNow()
});
