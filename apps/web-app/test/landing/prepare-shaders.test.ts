import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as TestClock from 'effect/testing/TestClock';

import { prepareShaders } from '../../src/landing/task/prepare-shaders.task.ts';

it.effect('resumes rendering after shader readiness or failure', () =>
    Effect.gen(function* () {
        let count = 0;
        const resume = () => {
            count += 1;
        };
        yield* prepareShaders(Effect.void, resume);
        expect(count).toBe(1);
        yield* prepareShaders(Effect.fail('unavailable'), resume);
        expect(count).toBe(2);
    })
);

it.effect('resumes rendering after four seconds without shader readiness', () =>
    Effect.gen(function* () {
        let resumed = false;
        const fiber = yield* Effect.forkChild(
            prepareShaders(Effect.never, () => {
                resumed = true;
            })
        );
        yield* TestClock.adjust('3999 millis');
        expect(resumed).toBe(false);
        yield* TestClock.adjust('1 milli');
        yield* Fiber.join(fiber);
        expect(resumed).toBe(true);
    })
);

it.effect('does not resume a disposed renderer after shader compilation is interrupted', () =>
    Effect.gen(function* () {
        let resumed = false;
        const fiber = yield* Effect.forkChild(
            prepareShaders(Effect.never, () => {
                resumed = true;
            })
        );
        yield* TestClock.adjust('1 second');
        yield* Fiber.interrupt(fiber);
        yield* TestClock.adjust('5 seconds');
        expect(resumed).toBe(false);
    })
);
