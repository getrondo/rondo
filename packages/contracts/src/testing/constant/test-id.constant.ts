import * as Schema from 'effect/Schema';

import { ActionIdSchema } from '../../action/schema/action.id-schema.ts';
import { AliasIdSchema } from '../../person/schema/alias.id-schema.ts';
import { PersonIdSchema } from '../../person/schema/person.id-schema.ts';
import { EntryIdSchema } from '../../record/schema/entry.id-schema.ts';
import { MatchIdSchema } from '../../record/schema/match.id-schema.ts';
import { SessionIdSchema } from '../../session/schema/session.id-schema.ts';
import { VenueIdSchema } from '../../venue/schema/venue.id-schema.ts';

export const testId = {
    person: Schema.decodeSync(PersonIdSchema),
    session: Schema.decodeSync(SessionIdSchema),
    venue: Schema.decodeSync(VenueIdSchema),
    alias: Schema.decodeSync(AliasIdSchema),
    entry: Schema.decodeSync(EntryIdSchema),
    match: Schema.decodeSync(MatchIdSchema),
    action: Schema.decodeSync(ActionIdSchema)
};
