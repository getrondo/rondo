import { text, time, interval, smallint } from 'drizzle-orm/pg-core';

import { daterange } from '../../@generic/constant/daterange.constant.ts';
import { createdAt } from '../../@generic/util/created-at.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { activity } from '../../community/table/activity.table.ts';
import { community } from '../../community/table/community.table.ts';
import { venue } from '../../venue/table/venue.table.ts';
import { scheduling } from '../constant/scheduling.constant.ts';

import type { SeriesIdType } from '@rondo/contracts';

export const series = scheduling.table('series', {
    id: id().$type<SeriesIdType>(),
    communityId: requiredRef('community_id', () => community.id),
    activityId: requiredRef('activity_id', () => activity.id),
    venueId: ref('venue_id', () => venue.id),
    name: text('name').notNull(),
    rrule: text('rrule').notNull(),
    localStart: time('local_start').notNull(),
    duration: interval('duration').notNull(),
    capacityMin: smallint('capacity_min'),
    capacityMax: smallint('capacity_max'),
    gkSlots: smallint('gk_slots').notNull().default(0),
    publishOffset: interval('publish_offset'),
    cancelCutoffOffset: interval('cancel_cutoff_offset'),
    active: daterange('active').notNull(),
    createdAt: createdAt()
});
