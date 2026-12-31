import * as Schema from 'effect/Schema';

export const SnapshotUsersSchema = Schema.Array(
    Schema.Struct({
        id: Schema.Int,
        first: Schema.NullOr(Schema.String),
        last: Schema.NullOr(Schema.String),
        username: Schema.NullOr(Schema.String),
        bot: Schema.Boolean,
        deleted: Schema.Boolean,
        member: Schema.Boolean
    })
);
