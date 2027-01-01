import { bigint, boolean, jsonb, index } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { person } from '../../person/table/person.table.ts';
import { session } from '../../session/table/session.table.ts';
import { play } from '../constant/play.constant.ts';

import type { EntryIdType } from '@rondo/contracts';

// What players add about a game. Rows are only added: the record is the result of reading them in order
export const gameEntry = play.table(
    'game_entry',
    {
        id: id().$type<EntryIdType>(),
        sequence: bigint('sequence', { mode: 'number' }).generatedAlwaysAsIdentity(),
        sessionId: requiredRef('session_id', () => session.id),
        personId: requiredRef('person_id', () => person.id, 'restrict'),
        isAdmin: boolean('is_admin').notNull(),
        body: jsonb('body').notNull(),
        happenedAt: instant('happened_at').notNull(),
        createdAt: createdAt()
    },
    t => [index('game_entry_session_idx').on(t.sessionId, t.sequence)]
);
