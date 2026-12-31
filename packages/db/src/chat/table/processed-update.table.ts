import { bigint, integer } from 'drizzle-orm/pg-core';

import { instant } from '../../@generic/util/instant.util.ts';
import { comms } from '../constant/comms.constant.ts';

export const processedUpdate = comms.table('processed_update', {
    updateId: bigint('update_id', { mode: 'number' }).primaryKey(),
    attempts: integer('attempts').notNull().default(1),
    doneAt: instant('done_at'),
    at: instant('at').notNull().defaultNow()
});
