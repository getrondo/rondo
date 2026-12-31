import { text, uniqueIndex } from 'drizzle-orm/pg-core';

import { id } from '../../@generic/util/id.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { activity } from '../../community/table/activity.table.ts';
import { community } from '../../community/table/community.table.ts';
import { league } from '../constant/league.constant.ts';

export const squad = league.table(
    'squad',
    {
        id: id(),
        communityId: requiredRef('community_id', () => community.id),
        activityId: ref('activity_id').references(() => activity.id, { onDelete: 'set null' }),
        name: text('name').notNull()
    },
    t => [uniqueIndex('squad_name_uq').on(t.communityId, t.name)]
);
