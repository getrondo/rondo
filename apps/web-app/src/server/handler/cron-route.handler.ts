import { runMaintenance, runTeamsTick } from '@rondo/bot';
import * as Config from 'effect/Config';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { hasBearerSecret } from '../util/has-bearer-secret.util.ts';

import { httpRoute } from './http-route.handler.ts';

export const cronRoute = (name: 'maintenance' | 'teams') =>
    httpRoute(request =>
        Effect.gen(function* () {
            const secret = yield* Config.option(Config.Redacted('CRON_SECRET'));

            if (!hasBearerSecret(request.headers.get('authorization'), secret)) {
                return new Response(null, { status: 401 });
            }

            const now = yield* DateTime.nowAsDate;
            const result =
                name === 'maintenance'
                    ? yield* runMaintenance(now).pipe(Effect.withSpan('Cron.maintenance'))
                    : yield* runTeamsTick(now).pipe(Effect.withSpan('Cron.teams'));

            return Response.json(result);
        })
    );
