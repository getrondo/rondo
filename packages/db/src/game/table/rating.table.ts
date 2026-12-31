import { doublePrecision, integer, primaryKey } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { activity } from '../../community/table/activity.table.ts';
import { person } from '../../person/table/person.table.ts';
import { playPrivate } from '../constant/play-private.constant.ts';
import { ratingModelEnum } from '../constant/rating-model-enum.constant.ts';

export const rating = playPrivate.table(
    'rating',
    {
        personId: requiredRef('person_id', () => person.id),
        activityId: requiredRef('activity_id', () => activity.id),
        model: enumColumn(ratingModelEnum, 'model').notNull(),
        mu: doublePrecision('mu').notNull(),
        sigma: doublePrecision('sigma').notNull(),
        games: integer('games').notNull().default(0),
        updatedAt: updatedAt()
    },
    t => [primaryKey({ columns: [t.personId, t.activityId, t.model] })]
);
