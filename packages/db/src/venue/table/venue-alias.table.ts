import { text, primaryKey } from 'drizzle-orm/pg-core';

import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { venueSchema } from '../constant/venue-schema.constant.ts';

import { venue } from './venue.table.ts';

export const venueAlias = venueSchema.table(
    'venue_alias',
    {
        venueId: requiredRef('venue_id', () => venue.id),
        aliasNorm: text('alias_norm').notNull()
    },
    t => [primaryKey({ columns: [t.venueId, t.aliasNorm] })]
);
