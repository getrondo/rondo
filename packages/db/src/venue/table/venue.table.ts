import { type VenueIdType, VenueKindEnum } from '@rondo/contracts';
import { sql } from 'drizzle-orm';
import { text, smallint, doublePrecision, boolean, jsonb, time, uniqueIndex, check } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { community } from '../../community/table/community.table.ts';
import { venueKindEnum } from '../constant/venue-kind-enum.constant.ts';
import { venueSchema } from '../constant/venue-schema.constant.ts';
import { venueStatusEnum } from '../constant/venue-status-enum.constant.ts';
import { VenueStatusEnum } from '../enum/venue-status.enum.ts';

export const venue = venueSchema.table(
    'venue',
    {
        id: id().$type<VenueIdType>(),
        communityId: requiredRef('community_id', () => community.id),
        name: text('name').notNull(),
        shortName: text('short_name'),
        station: text('station'),
        kind: venueKindEnum('kind').notNull().default(VenueKindEnum.TRAINING),
        address: text('address'),
        district: smallint('district'),
        lat: doublePrecision('lat'),
        lng: doublePrecision('lng'),
        mapUrl: text('map_url'),
        transit: text('transit'),
        indoor: boolean('indoor'),
        parking: text('parking'),
        rules: text('rules'),
        cancellationPolicy: jsonb('cancellation_policy').notNull().default({}),
        hardEndLocal: time('hard_end_local'),
        status: venueStatusEnum('status').notNull().default(VenueStatusEnum.ACTIVE),
        createdAt: createdAt(),
        updatedAt: updatedAt()
    },
    t => [
        uniqueIndex('venue_community_name_uq').on(t.communityId, t.name),
        check('venue_lat_ck', sql`${t.lat} is null or ${t.lat} between -90 and 90`),
        check('venue_lng_ck', sql`${t.lng} is null or ${t.lng} between -180 and 180`),
        check('venue_district_ck', sql`${t.district} is null or ${t.district} between 1 and 23`)
    ]
);
