import * as Schema from 'effect/Schema';

// The bot owns the short id codec. Both links carry the same opaque value
export const GameLinkSchema = Schema.Union([
    Schema.Struct({ startapp: Schema.NonEmptyString }),
    Schema.Struct({ g: Schema.NonEmptyString })
]);
