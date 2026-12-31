import { smallint, primaryKey } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { person } from '../../person/table/person.table.ts';
import { footEnum } from '../constant/foot-enum.constant.ts';
import { org } from '../constant/org.constant.ts';
import { positionEnum } from '../constant/position-enum.constant.ts';

import { activity } from './activity.table.ts';

export const playerProfile = org.table(
    'player_profile',
    {
        personId: requiredRef('person_id', () => person.id),
        activityId: requiredRef('activity_id', () => activity.id),
        positions: enumColumn(positionEnum, 'positions').array().notNull().default([]),
        preferredFoot: enumColumn(footEnum, 'preferred_foot'),
        selfLevel: smallint('self_level'),
        updatedAt: updatedAt()
    },
    t => [primaryKey({ columns: [t.personId, t.activityId] })]
);
