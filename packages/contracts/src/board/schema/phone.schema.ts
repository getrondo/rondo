import * as Schema from 'effect/Schema';

import { EntryBodySchema } from '../../record/schema/entry-body.schema.ts';
import { EntryIdSchema } from '../../record/schema/entry.id-schema.ts';
import { MatchIdSchema } from '../../record/schema/match.id-schema.ts';

import { BoardAnswerSchema } from './board-answer.schema.ts';
import { BoardRequestSchema } from './board-request.schema.ts';

const pair = Schema.Tuple([Schema.Int, Schema.Int]);
const clock = Schema.Struct({ startedAt: Schema.NullOr(Schema.Int), spentMs: Schema.Int });
const slot = Schema.Struct({ clock, pair: Schema.NullOr(pair) });
const { field } = EntryBodySchema.cases.goal.fields;
const done = Schema.Union([
    Schema.Struct({ kind: Schema.Literal('goal'), goalId: EntryIdSchema, team: Schema.Int, field }),
    Schema.Struct({ kind: Schema.Literal('end'), matchId: MatchIdSchema, teams: pair, field, clock })
]);

export const PhoneSchema = Schema.Struct({
    board: BoardAnswerSchema.fields.board,
    mark: BoardRequestSchema.fields.mark,
    // Only the outgoing batch is capped. A phone can hold several batches offline
    pending: Schema.Array(BoardRequestSchema.fields.entries.value),
    done: Schema.Array(done),
    fields: Schema.Tuple([slot, slot])
});
