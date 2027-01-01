import { TelegramService } from '@rondo/telegram';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

export const holdReply = Effect.fn('Test.holdReply')(function* <Value, Failure, Requirements>(
    method: string,
    work: Effect.Effect<Value, Failure, Requirements>
) {
    const received = yield* Deferred.make<boolean>();
    const resume = yield* Deferred.make<boolean>();
    const fiber = yield* work.pipe(
        Effect.updateService(TelegramService, telegram => ({
            ...telegram,
            call: (name, request, options) =>
                telegram
                    .call(name, request, options)
                    .pipe(
                        Effect.tap(() =>
                            name === method ? Deferred.succeed(received, true).pipe(Effect.andThen(Deferred.await(resume))) : Effect.void
                        )
                    )
        })),
        Effect.forkChild
    );
    yield* Deferred.await(received);
    return () => Deferred.succeed(resume, true).pipe(Effect.andThen(Fiber.join(fiber)));
});
