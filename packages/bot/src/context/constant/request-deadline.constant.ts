import * as Cause from 'effect/Cause';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';

// Leave ten seconds of the platform minute for interrupted fibers to finish their finalizers
const budgetMs = 50_000;

export const requestDeadline = Clock.currentTimeMillis.pipe(
    Effect.map(
        started =>
            <Value, Failure, Requirements>(work: Effect.Effect<Value, Failure, Requirements>) =>
                Clock.currentTimeMillis.pipe(
                    Effect.flatMap(now => {
                        const remaining = started + budgetMs - now;

                        return remaining > 0 ? work.pipe(Effect.timeout(remaining)) : Effect.fail(new Cause.TimeoutError());
                    })
                )
    )
);
