import { requestDeadline, type BotServicesType } from '@rondo/bot';
import { causeCodes, type CoreServicesType } from '@rondo/core';
import * as Effect from 'effect/Effect';

import type { AssistantServicesType } from '@rondo/assistant';
import type { DbService } from '@rondo/db';
import type { TelegramService } from '@rondo/telegram';

type Services = DbService | BotServicesType | CoreServicesType | TelegramService | AssistantServicesType;
type RunAfterwards = <Value, Failure>(work: Effect.Effect<Value, Failure, Services>) => Effect.Effect<void>;

export const httpRoute =
    <Failure>(accept: (request: Request, runAfterwards: RunAfterwards) => Effect.Effect<Response, Failure, Services>) =>
    (request: Request, schedule: (work: Effect.Effect<void, never, Services>) => void) =>
        Effect.gen(function* () {
            const within = yield* requestDeadline;
            const runAfterwards: RunAfterwards = work =>
                Effect.sync(() =>
                    schedule(
                        within(work).pipe(
                            Effect.asVoid,
                            Effect.catchCause(cause => Effect.logError('deferred_work_failed', causeCodes(cause)))
                        )
                    )
                );

            return yield* within(accept(request, runAfterwards));
        }).pipe(
            Effect.tapCause(cause => Effect.logError('http_request_failed', causeCodes(cause))),
            Effect.catchCause(() => Effect.succeed(new Response(null, { status: 500 })))
        );
