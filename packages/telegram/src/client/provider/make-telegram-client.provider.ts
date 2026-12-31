import { isError } from '@rnw-community/shared';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import { GrammyError, type Api } from 'grammy';

import { timeoutSeconds } from '../constant/timeout-seconds.constant.ts';
import { TelegramApiError } from '../error/telegram-api.error.ts';

import type { CallOptionsInterface } from '../interface/call-options.interface.ts';

// A request started with less time left would often end with an unknown result
const leastAttemptMs = 2000;
const onceOnly = new Set(['pinChatMessage', 'answerCallbackQuery', 'sendChatAction', 'setMyCommands']);

const failureOf = (method: string, error: unknown): TelegramApiError => {
    const isRateLimited = error instanceof GrammyError && error.error_code === 429;
    return TelegramApiError.make({
        method,
        description: isError(error) ? error.message : String(error),
        isUncertain: !(error instanceof GrammyError) || error.error_code >= 500,
        isRateLimited,
        retryAfterSeconds: isRateLimited ? (error.parameters.retry_after ?? null) : null
    });
};

const requestUntil = <Value, Failure, Requirements>(
    request: Effect.Effect<Value, TelegramApiError>,
    guard: Effect.Effect<unknown, Failure, Requirements>,
    { deadline, waitLeftMs }: { readonly deadline: number; readonly waitLeftMs: number }
): Effect.Effect<Value, TelegramApiError | Failure, Requirements> =>
    request.pipe(
        Effect.catchTag('TelegramApiError', error =>
            Effect.gen(function* () {
                const waitMs = (error.retryAfterSeconds ?? Infinity) * 1000;

                if (waitMs > waitLeftMs || (yield* Clock.currentTimeMillis) + waitMs + leastAttemptMs > deadline) {
                    return yield* error;
                }

                yield* Effect.sleep(waitMs);
                yield* guard;

                return yield* requestUntil(request, guard, { deadline, waitLeftMs: waitLeftMs - waitMs });
            })
        )
    );

export const makeTelegramClient = (api: Api) => {
    const call = Effect.fnUntraced(function* <Value, Failure = never, Requirements = never>(
        method: string,
        request: (client: Api) => Promise<Value>,
        options?: CallOptionsInterface<Failure, Requirements>
    ): Effect.fn.Return<Value, TelegramApiError | Failure, Requirements> {
        const once = Effect.tryPromise({ try: () => request(api), catch: error => failureOf(method, error) });
        const maxWaitMs = onceOnly.has(method) ? 0 : (options?.maxWaitSeconds ?? timeoutSeconds) * 1000;
        const timedOut = TelegramApiError.make({
            method,
            description: `no answer in ${timeoutSeconds} seconds`,
            isUncertain: true,
            isRateLimited: false,
            retryAfterSeconds: null
        });

        return yield* Clock.currentTimeMillis.pipe(
            Effect.flatMap(startedAt =>
                requestUntil(once, options?.guard ?? Effect.void, { deadline: startedAt + timeoutSeconds * 1000, waitLeftMs: maxWaitMs })
            ),
            Effect.timeoutOrElse({ duration: timeoutSeconds * 1000, orElse: () => Effect.fail(timedOut) }),
            Effect.withSpan(`Telegram.${method}`)
        );
    });

    return { botId: Number(api.token.split(':')[0]), call };
};
