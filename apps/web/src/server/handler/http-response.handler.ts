import { causeCodes } from '@rondo/core';
import * as Effect from 'effect/Effect';

export const httpResponse = <Failure, Requirements>(work: Effect.Effect<Response, Failure, Requirements>) =>
    work.pipe(
        Effect.tapCause(cause => Effect.logError('http_request_failed', causeCodes(cause))),
        Effect.catchCause(() => Effect.succeed(new Response(null, { status: 500 })))
    );
