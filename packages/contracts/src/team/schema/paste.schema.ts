import * as Schema from 'effect/Schema';

import { PersonIdSchema } from '../../person/schema/person.id-schema.ts';

const member = Schema.Struct({
    name: Schema.String,
    personId: Schema.NullOr(PersonIdSchema),
    candidates: Schema.Array(Schema.Struct({ personId: PersonIdSchema, label: Schema.String })),
    guests: Schema.Int,
    hostName: Schema.NullOr(Schema.String),
    isGk: Schema.Boolean,
    isGuest: Schema.Boolean
});

export const PasteSchema = Schema.Struct({
    revision: Schema.Int,
    teams: Schema.Array(Schema.Struct({ colour: Schema.NullOr(Schema.String), members: Schema.Array(member) }))
});
