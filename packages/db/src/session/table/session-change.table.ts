import { jsonb, boolean, index } from 'drizzle-orm/pg-core';

import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { person } from '../../person/table/person.table.ts';
import { scheduling } from '../constant/scheduling.constant.ts';

import { session } from './session.table.ts';

export const sessionChange = scheduling.table(
    'session_change',
    {
        id: id(),
        sessionId: requiredRef('session_id', () => session.id),
        at: instant('at').notNull().defaultNow(),
        actorPersonId: ref('actor_person_id').references(() => person.id, { onDelete: 'set null' }),
        diff: jsonb('diff').notNull(),
        notified: boolean('notified').notNull().default(false)
    },
    t => [index('session_change_session_idx').on(t.sessionId, t.at)]
);
