import { requestDeadline, type BotServicesType } from '@rondo/bot';
import { causeCodes, type CoreServicesType } from '@rondo/core';
import 'server-only';
import * as Effect from 'effect/Effect';
import { after } from 'next/server';

import { httpResponse } from './handler/http-response.handler.ts';
import { serverRuntime } from './server.runtime';

import type { AssistantServicesType } from '@rondo/assistant';
import type { DbService } from '@rondo/db';
import type { TelegramService } from '@rondo/telegram';

type Services = DbService | BotServicesType | CoreServicesType | TelegramService | AssistantServicesType;

type RunAfterwards = <Value, Failure>(work: Effect.Effect<Value, Failure, Services>) => Effect.Effect<void>;

export const postRoute =
    <Failure>(accept: (request: Request, runAfterwards: RunAfterwards) => Effect.Effect<Response, Failure, Services>) =>
    async (request: Request): Promise<Response> =>
        await serverRuntime.runPromise(
            Effect.gen(function* () {
                const within = yield* requestDeadline;
                const runAfterwards: RunAfterwards = work =>
                    Effect.sync(() =>
                        after(async () => {
                            await serverRuntime.runPromise(
                                within(work).pipe(Effect.catchCause(cause => Effect.logError('deferred_work_failed', causeCodes(cause))))
                            );
                        })
                    );

                return yield* within(accept(request, runAfterwards));
            }).pipe(httpResponse)
        );
