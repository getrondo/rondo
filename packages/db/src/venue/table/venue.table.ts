import { sql } from 'drizzle-orm';
import { text, smallint, doublePrecision, boolean, jsonb, time, uniqueIndex, check } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { community } from '../../community/table/community.table.ts';
import { venueKindEnum } from '../constant/venue-kind-enum.constant.ts';
import { venueSchema } from '../constant/venue-schema.constant.ts';
import { venueStatusEnum } from '../constant/venue-status-enum.constant.ts';

import type { VenueIdType } from '@rondo/contracts';

export const venue = venueSchema.table(
    'venue',
    {
        id: id().$type<VenueIdType>(),
        communityId: requiredRef('community_id', () => community.id),
        name: text('name').notNull(),
        shortName: text('short_name'),
        station: text('station'),
        kind: enumColumn(venueKindEnum, 'kind').notNull().default('training'),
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
        status: enumColumn(venueStatusEnum, 'status').notNull().default('active'),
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
