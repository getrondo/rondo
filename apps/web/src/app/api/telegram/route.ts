import { handleUpdate } from '@rondo/bot/handle-update';
import { verifyWebhookSecret, webhookSecretHeader } from '@rondo/telegram/webhook/verify-webhook-secret';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { postRoute } from '../../../server/post-route.ts';
import { readJson } from '../../../server/read-json.ts';

export const maxDuration = 60;

export const POST = postRoute((request, runAfterwards) =>
    Effect.gen(function* () {
        const secret = yield* Config.Redacted('TELEGRAM_WEBHOOK_SECRET');
        yield* verifyWebhookSecret(request.headers.get(webhookSecretHeader), secret);
        const body = yield* readJson(request);
        // The model is slow, so the assistant and venue proposals run after the reply. Commands, menu taps and typed menu input run first: a failure answers 500 and Telegram retries in order.
        const followUp = yield* handleUpdate(body);

        if (Option.isSome(followUp)) {
            yield* runAfterwards(followUp.value);
        }

        return new Response(null, { status: 200 });
    }).pipe(Effect.catchTag('InvalidWebhookSecretError', () => Effect.succeed(new Response(null, { status: 401 }))))
);
