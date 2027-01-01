import { text, smallint, integer, boolean, index } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { surfaceEnum } from '../constant/surface-enum.constant.ts';
import { venueSchema } from '../constant/venue-schema.constant.ts';

import { venue } from './venue.table.ts';

import type { FieldIdType } from '@rondo/contracts';

export const field = venueSchema.table(
    'field',
    {
        id: id().$type<FieldIdType>(),
        venueId: requiredRef('venue_id', () => venue.id),
        label: text('label').notNull(),
        surface: enumColumn(surfaceEnum, 'surface'),
        formatMax: smallint('format_max'),
        lengthM: integer('length_m'),
        widthM: integer('width_m'),
        indoor: boolean('indoor'),
        lit: boolean('lit')
    },
    t => [index('field_venue_idx').on(t.venueId)]
);
