import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { CalendarDateSchema, ClockTimeSchema } from '../../src/index.ts';

it.effect('preserves zero padding and leaves timezone and calendar checks to the scheduling service', () =>
    Effect.gen(function* () {
        for (const [schema, correct, wrong] of [
            [CalendarDateSchema, '2026-02-31', '2026-2-1'],
            [ClockTimeSchema, '25:01', '9:30']
        ] as const) {
            const value = yield* Schema.decodeEffect(schema)(correct);
            const wire = yield* Schema.encodeEffect(schema)(value);
            expect(wire).toBe(correct);
            const invalid = yield* Effect.isFailure(Schema.decodeEffect(schema)(wrong));
            expect(invalid).toBe(true);
        }
    })
);
