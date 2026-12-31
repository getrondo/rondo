import * as HttpApiEndpoint from 'effect/http-api/HttpApiEndpoint';
import * as HttpApiSchema from 'effect/http-api/HttpApiSchema';

import { BoardAnswerSchema } from '../schema/board-answer.schema.ts';
import { BoardRefusalSchema } from '../schema/board-refusal.schema.ts';
import { BoardRequestSchema } from '../schema/board-request.schema.ts';

export const BoardEndpoint = HttpApiEndpoint.post('board', '/api/game', {
    payload: BoardRequestSchema,
    success: BoardAnswerSchema,
    error: [...BoardRefusalSchema.members, HttpApiSchema.Empty(500)]
});
