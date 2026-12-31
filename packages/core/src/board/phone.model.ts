import * as Schema from 'effect/Schema';

import { BoardViewSchema, PhoneEntrySchema } from './board-view.model';

const PairSchema = Schema.Tuple([Schema.Int, Schema.Int]);
const ClockSchema = Schema.Struct({ startedAt: Schema.NullOr(Schema.Int), spentMs: Schema.Int });
const FieldSchema = Schema.Struct({
    clock: ClockSchema,
    // Chosen by hand for the match that has not begun
    pair: Schema.NullOr(PairSchema)
});
const DoneSchema = Schema.Union([
    Schema.Struct({ kind: Schema.Literal('goal'), goalId: Schema.String, team: Schema.Int, field: Schema.Literals([1, 2]) }),
    Schema.Struct({
        kind: Schema.Literal('end'),
        matchId: Schema.String,
        teams: PairSchema,
        field: Schema.Literals([1, 2]),
        clock: ClockSchema
    })
]);

// Everything one phone knows about a game. It is stored after every tap and works without a network
export const PhoneSchema = Schema.Struct({
    board: Schema.NullOr(BoardViewSchema),
    mark: Schema.NullOr(Schema.String),
    pending: Schema.Array(PhoneEntrySchema),
    done: Schema.Array(DoneSchema),
    fields: Schema.Tuple([FieldSchema, FieldSchema])
});

export type Phone = typeof PhoneSchema.Type;
export type Clock = typeof ClockSchema.Type;
export type Done = typeof DoneSchema.Type;
