import { text, uniqueIndex } from 'drizzle-orm/pg-core';

import { id } from '../../@generic/util/id.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { league } from '../constant/league.constant.ts';

import type { OpponentIdType } from '@rondo/contracts';

export const opponent = league.table(
    'opponent',
    {
        id: id().$type<OpponentIdType>(),
        communityId: requiredRef('community_id', () => community.id),
        name: text('name').notNull(),
        aliases: text('aliases').array().notNull().default([])
    },
    t => [uniqueIndex('opponent_name_uq').on(t.communityId, t.name)]
);
