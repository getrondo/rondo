import 'server-only';
import * as Effect from 'effect/Effect';
import { after } from 'next/server';

import { serverRuntime } from './server.runtime';

import type { AiGateway } from '@rondo/assistant/service/ai-gateway.service';
import type { Access } from '@rondo/core/access/admin-access';
import type { Db } from '@rondo/db/service/db.service';
import type { Telegram } from '@rondo/telegram/service/telegram.service';

type Services = Db | Telegram | Access | AiGateway;

// The answer goes out first, then this runs
export const runAfterwards = <Value, Failure>(work: Effect.Effect<Value, Failure, Services>) =>
    Effect.sync(() =>
        after(async () => {
            await serverRuntime.runPromise(work);
        })
    );

export const postRoute =
    <Failure>(accept: (request: Request) => Effect.Effect<Response, Failure, Services>) =>
    async (request: Request): Promise<Response> =>
        await serverRuntime.runPromise(
            accept(request).pipe(
                Effect.tapCause(Effect.logError),
                Effect.catchCause(() => Effect.succeed(new Response(null, { status: 500 })))
            )
        );
