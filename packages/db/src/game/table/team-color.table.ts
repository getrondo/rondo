import { text, uniqueIndex } from 'drizzle-orm/pg-core';

import { id } from '../../@generic/util/id.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { play } from '../constant/play.constant.ts';

import type { TeamColorIdType } from '@rondo/contracts';

export const teamColor = play.table(
    'team_color',
    {
        id: id().$type<TeamColorIdType>(),
        communityId: requiredRef('community_id', () => community.id),
        name: text('name').notNull(),
        emoji: text('emoji'),
        hex: text('hex')
    },
    t => [uniqueIndex('team_color_name_uq').on(t.communityId, t.name)]
);
