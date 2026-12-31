import { doublePrecision, index } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { activity } from '../../community/table/activity.table.ts';
import { person } from '../../person/table/person.table.ts';
import { session } from '../../session/table/session.table.ts';
import { playPrivate } from '../constant/play-private.constant.ts';
import { ratingModelEnum } from '../constant/rating-model-enum.constant.ts';

import { match } from './match.table.ts';

export const ratingEvent = playPrivate.table(
    'rating_event',
    {
        id: id(),
        personId: requiredRef('person_id', () => person.id),
        activityId: requiredRef('activity_id', () => activity.id),
        model: enumColumn(ratingModelEnum, 'model').notNull(),
        matchId: ref('match_id').references(() => match.id, { onDelete: 'set null' }),
        muBefore: doublePrecision('mu_before').notNull(),
        muAfter: doublePrecision('mu_after').notNull(),
        sigmaBefore: doublePrecision('sigma_before').notNull(),
        sigmaAfter: doublePrecision('sigma_after').notNull(),
        at: instant('at').notNull().defaultNow(),
        sessionId: ref('session_id').references(() => session.id, { onDelete: 'set null' })
    },
    t => [index('rating_event_person_idx').on(t.personId, t.at)]
);
