import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import { TelegramService } from '../service/telegram.service.ts';

export const interruptSend = Effect.fn('Testing.interruptSend')(function* <Value, Failure, Requirements>(
    work: Effect.Effect<Value, Failure, Requirements>,
    method: string
) {
    const started = yield* Deferred.make<boolean>();
    const fiber = yield* Effect.forkChild(
        work.pipe(
            Effect.updateService(TelegramService, telegram => ({
                ...telegram,
                call: (name, request, options) =>
                    name === method
                        ? Deferred.succeed(started, true).pipe(Effect.andThen(Effect.never))
                        : telegram.call(name, request, options)
            }))
        )
    );
    yield* Deferred.await(started);
    yield* Fiber.interrupt(fiber);
});
