import * as Schema from 'effect/Schema';

export const SnapshotMessageSchema = Schema.Struct({
    id: Schema.Int,
    topic: Schema.optional(Schema.NullOr(Schema.Int)),
    poll: Schema.optional(
        Schema.Struct({ id: Schema.String, answers: Schema.Array(Schema.Struct({ option: Schema.String, text: Schema.String })) })
    )
});
