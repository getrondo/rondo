import { requestDeadline } from '@rondo/bot/context/constant/request-deadline.constant';
import 'server-only';
import * as Effect from 'effect/Effect';
import { after } from 'next/server';

import { serverRuntime } from './server.runtime';

import type { AiGateway } from '@rondo/assistant/service/ai-gateway.service';
import type { DialogService } from '@rondo/bot/dialog/service/dialog.service';
import type { CoreServicesType } from '@rondo/core';
import type { DbService } from '@rondo/db';
import type { TelegramService } from '@rondo/telegram';

type Services = DbService | DialogService | CoreServicesType | TelegramService | AiGateway;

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
                            await serverRuntime.runPromise(within(work).pipe(Effect.catchCause(Effect.logError)));
                        })
                    );

                return yield* within(accept(request, runAfterwards));
            }).pipe(
                Effect.tapCause(Effect.logError),
                Effect.catchCause(() => Effect.succeed(new Response(null, { status: 500 })))
            )
        );
