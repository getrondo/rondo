import { VenueKindEnum } from '@rondo/contracts';

import { venueSchema } from './venue-schema.constant.ts';

export const venueKindEnum = venueSchema.enum('venue_kind', VenueKindEnum);
