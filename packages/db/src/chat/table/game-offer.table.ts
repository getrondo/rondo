import { bigint, jsonb, primaryKey } from 'drizzle-orm/pg-core';

import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { session } from '../../session/table/session.table.ts';
import { comms } from '../constant/comms.constant.ts';

export const gameOffer = comms.table(
    'game_offer',
    {
        communityId: requiredRef('community_id', () => community.id),
        startsAt: instant('starts_at').notNull(),
        tgUserId: bigint('tg_user_id', { mode: 'bigint' }),
        dueAt: instant('due_at').notNull(),
        sessionId: ref('session_id', () => session.id),
        draft: jsonb('draft')
    },
    t => [primaryKey({ columns: [t.communityId, t.startsAt] })]
);
