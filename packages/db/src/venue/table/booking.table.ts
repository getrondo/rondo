import { integer, text, index } from 'drizzle-orm/pg-core';

import { tstzrange } from '../../@generic/constant/tstzrange.constant.ts';
import { createdAt } from '../../@generic/util/created-at.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { person } from '../../person/table/person.table.ts';
import { bookingStatusEnum } from '../constant/booking-status-enum.constant.ts';
import { venueSchema } from '../constant/venue-schema.constant.ts';
import { BookingStatusEnum } from '../enum/booking-status.enum.ts';

import { field } from './field.table.ts';

export const booking = venueSchema.table(
    'booking',
    {
        id: id(),
        fieldId: requiredRef('field_id', () => field.id, 'restrict'),
        during: tstzrange('during').notNull(),
        status: bookingStatusEnum('status').notNull().default(BookingStatusEnum.HELD),
        costCents: integer('cost_cents'),
        cancelDeadline: instant('cancel_deadline'),
        bookedByPersonId: ref('booked_by_person_id', () => person.id),
        externalRef: text('external_ref'),
        createdAt: createdAt()
    },
    t => [index('booking_field_idx').on(t.fieldId)]
);
