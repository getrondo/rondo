import { integer, text, index } from 'drizzle-orm/pg-core';

import { tstzrange } from '../../@generic/constant/tstzrange.constant.ts';
import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { person } from '../../person/table/person.table.ts';
import { bookingStatusEnum } from '../constant/booking-status-enum.constant.ts';
import { venueSchema } from '../constant/venue-schema.constant.ts';

import { field } from './field.table.ts';

export const booking = venueSchema.table(
    'booking',
    {
        id: id(),
        fieldId: requiredRef('field_id', () => field.id, 'restrict'),
        during: tstzrange('during').notNull(),
        status: enumColumn(bookingStatusEnum, 'status').notNull().default('held'),
        costCents: integer('cost_cents'),
        cancelDeadline: instant('cancel_deadline'),
        bookedByPersonId: ref('booked_by_person_id').references(() => person.id, { onDelete: 'set null' }),
        externalRef: text('external_ref'),
        createdAt: createdAt()
    },
    t => [index('booking_field_idx').on(t.fieldId)]
);
