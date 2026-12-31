import { text, primaryKey } from 'drizzle-orm/pg-core';

import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { activity } from '../../community/table/activity.table.ts';
import { person } from '../../person/table/person.table.ts';
import { playPrivate } from '../constant/play-private.constant.ts';

export const homeColour = playPrivate.table(
    'home_colour',
    {
        personId: requiredRef('person_id', () => person.id),
        activityId: requiredRef('activity_id', () => activity.id),
        colour: text('colour').notNull(),
        updatedAt: updatedAt()
    },
    t => [primaryKey({ columns: [t.personId, t.activityId] })]
);
