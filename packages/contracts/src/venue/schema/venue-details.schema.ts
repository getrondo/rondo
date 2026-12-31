import * as Schema from 'effect/Schema';

export const VenueDetailsSchema = Schema.Struct({
    shortName: Schema.optional(Schema.NonEmptyString),
    station: Schema.optional(Schema.NonEmptyString),
    address: Schema.optional(Schema.String),
    district: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 23 }))),
    indoor: Schema.optional(Schema.Boolean)
});
