import { VenueStatusEnum } from '../enum/venue-status.enum.ts';

import { venueSchema } from './venue-schema.constant.ts';

export const venueStatusEnum = venueSchema.enum('venue_status', VenueStatusEnum);
