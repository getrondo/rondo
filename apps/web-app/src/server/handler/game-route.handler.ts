import { BoardService, RecordPostService } from '@rondo/bot';
import { BoardAnswerSchema, BoardRefusalSchema } from '@rondo/contracts';
import { causeCodes } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { readJson } from '../util/read-json.util.ts';

import { httpRoute } from './http-route.handler.ts';

const encodeAnswer = Schema.encodeEffect(BoardAnswerSchema);
const encodeRefusal = Schema.encodeEffect(BoardRefusalSchema);

const refuse = (status: 400 | 401 | 409, refusal: typeof BoardRefusalSchema.Type) =>
    encodeRefusal(refusal).pipe(Effect.map(body => Response.json(body, { status })));

export const gameRoute = httpRoute((request, runAfterwards) =>
    Effect.gen(function* () {
        const { answerBoard } = yield* BoardService;
        const { refreshPost } = yield* RecordPostService;
        const body = yield* readJson(request);
        // BoardService decodes BoardRequestSchema before verifying the launch
        const { sessionId, answer, isChanged } = yield* answerBoard(body);

        if (isChanged) {
            // The phone does not wait for Telegram. A post that stays behind is repaired by the next run of the jobs
            yield* runAfterwards(
                refreshPost(sessionId).pipe(
                    Effect.catchCause(cause => Effect.logError('board_refresh_failed', causeCodes(cause), { sessionId }))
                )
            );
        }

        // An invalid server answer is a defect. Only request decoding can yield a 400.
        const encoded = yield* encodeAnswer(answer).pipe(Effect.orDie);
        return Response.json(encoded, { headers: { 'cache-control': 'no-store' } });
    }).pipe(
        Effect.catchTags({
            InvalidInitDataError: () => refuse(401, { code: 'open_again' }),
            ActionFailedError: ({ failure }) => refuse(409, { code: failure.code }),
            SchemaError: () => refuse(400, { code: 'malformed' })
        })
    )
);
