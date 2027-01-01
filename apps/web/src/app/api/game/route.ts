import { BoardService, RecordPostService } from '@rondo/bot';
import { causeCodes } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { postRoute } from '../../../server/post-route.ts';
import { readJson } from '../../../server/read-json.ts';

import type { BoardRefusalSchema } from '@rondo/contracts';

export const maxDuration = 60;

const refuse = (status: 400 | 401 | 409, code: (typeof BoardRefusalSchema.Type)['code']) =>
    Effect.succeed(Response.json({ code }, { status }));

export const POST = postRoute((request, runAfterwards) =>
    Effect.gen(function* () {
        const { answerBoard } = yield* BoardService;
        const { refreshPost } = yield* RecordPostService;
        const body = yield* readJson(request);
        const { sessionId, answer, isChanged } = yield* answerBoard(body);

        if (isChanged) {
            // The phone does not wait for Telegram. A post that stays behind is repaired by the next run of the jobs
            yield* runAfterwards(
                refreshPost(sessionId).pipe(
                    Effect.catchCause(cause => Effect.logError('board_refresh_failed', causeCodes(cause), { sessionId }))
                )
            );
        }

        return Response.json(answer, { headers: { 'cache-control': 'no-store' } });
    }).pipe(
        Effect.catchTags({
            InvalidInitDataError: () => refuse(401, 'open_again'),
            ActionFailedError: ({ failure }) => refuse(409, failure.code),
            SchemaError: () => refuse(400, 'malformed')
        })
    )
);
