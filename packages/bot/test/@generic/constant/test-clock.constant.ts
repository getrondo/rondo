import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

const thursdayMorning = Date.parse('2026-11-26T09:00:00Z');

const kickOff = Date.parse('2026-11-27T18:05:00Z');

const time = { current: thursdayMorning };

const advanceNow = (millis: number) =>
    Effect.sync(() => {
        time.current += millis;
    });

const setNow = (millis: number) =>
    Effect.sync(() => {
        time.current = millis;
    });

const FixedClockLayer = Layer.effect(
    Clock.Clock,
    Effect.gen(function* () {
        const real = yield* Clock.Clock;

        return {
            currentTimeMillisUnsafe: () => time.current,
            currentTimeMillis: Effect.sync(() => time.current),
            currentTimeNanosUnsafe: () => BigInt(time.current) * 1_000_000n,
            currentTimeNanos: Effect.sync(() => BigInt(time.current) * 1_000_000n),
            monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe(),
            monotonicTimeNanos: real.monotonicTimeNanos,
            sleep: duration => real.sleep(duration)
        } satisfies Clock.Clock;
    })
);

export const testClock = { thursdayMorning, kickOff, advanceNow, setNow, FixedClockLayer };
