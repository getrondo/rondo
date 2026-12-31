import * as Schema from 'effect/Schema';

import { BoardViewSchema } from './board-view.schema.ts';

export const BoardAnswerSchema = Schema.Struct({ mark: Schema.String, board: Schema.NullOr(BoardViewSchema) });
