import * as Schema from 'effect/Schema';

export const VenueIdSchema = Schema.String.annotate({ expected: 'a venue id' }).pipe(Schema.brand('VenueId'));
