import * as Schema from 'effect/Schema';

import { PersonIdSchema } from '../../person/schema/person.id-schema.ts';

const players = Schema.Array(PersonIdSchema);
const teams = Schema.Array(players);
const snapshot = Schema.Struct({ teams, colours: Schema.Array(Schema.String), locks: players, keepers: players, pending: players });

export const DraftStateSchema = Schema.Struct({
    ...snapshot.fields,
    variants: Schema.Array(teams),
    reasons: Schema.Array(Schema.String),
    variant: Schema.Int,
    history: Schema.Array(snapshot),
    joined: players,
    left: players,
    lastTap: Schema.NullOr(Schema.String),
    keeperEdits: Schema.optional(players)
});
