import { text, jsonb, uniqueIndex } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { org } from '../constant/org.constant.ts';
import { sportEnum } from '../constant/sport-enum.constant.ts';

import { community } from './community.table.ts';

import type { ActivityIdType } from '@rondo/contracts';

export const activity = org.table(
    'activity',
    {
        id: id().$type<ActivityIdType>(),
        communityId: requiredRef('community_id', () => community.id),
        sport: enumColumn(sportEnum, 'sport').notNull(),
        name: text('name').notNull(),
        defaults: jsonb('defaults').notNull().default({}),
        createdAt: createdAt()
    },
    t => [uniqueIndex('activity_name_uq').on(t.communityId, t.name)]
);
