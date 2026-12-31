import { BookingStatusEnum } from '../enum/booking-status.enum.ts';

import { venueSchema } from './venue-schema.constant.ts';

export const bookingStatusEnum = venueSchema.enum('booking_status', BookingStatusEnum);
