import * as Schema from 'effect/Schema';

const ballot = Schema.Struct({
    peer: Schema.Struct({ user: Schema.Int }),
    options: Schema.Array(Schema.String),
    date: Schema.DateFromString
});

export const SnapshotVotesSchema = Schema.Struct({ message: Schema.Int, votes: Schema.Array(ballot) });
