import * as Schema from 'effect/Schema';

import { PersonIdSchema } from '../../person/schema/person.id-schema.ts';
import { SessionIdSchema } from '../../session/schema/session.id-schema.ts';
import { VenueIdSchema } from '../../venue/schema/venue.id-schema.ts';

import { ActionFailureSchema } from './action-failure.schema.ts';

export const ActionResultSchema = Schema.Union([
    Schema.Struct({ failure: ActionFailureSchema }),
    Schema.Struct({ told: Schema.Literal(true), fresh: Schema.optionalKey(Schema.String) }),
    // Poll receipts saved before group forwarding only have the session and message ids
    Schema.Struct({ sessionId: SessionIdSchema, messageId: Schema.Int, pollId: Schema.optionalKey(Schema.String) }),
    Schema.Struct({
        sessionId: SessionIdSchema,
        openIn: Schema.optionalKey(Schema.String),
        messageId: Schema.optionalKey(Schema.Never),
        pollId: Schema.optionalKey(Schema.Never)
    }),
    Schema.Struct({ personId: PersonIdSchema }),
    Schema.Struct({ aliasId: Schema.String }),
    Schema.Struct({ venueId: VenueIdSchema })
]);
