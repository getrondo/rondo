import { expect, it } from '@effect/vitest';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { instantToLocalDate } from '../../src/@generic/util/instant-to-local-date.util.ts';

it.effect('uses the game timezone when the Effect clock crosses local midnight', () =>
    Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse('2026-07-26T21:59:59Z'));
        const before = yield* DateTime.nowAsDate;
        yield* TestClock.adjust('1 second');
        const after = yield* DateTime.nowAsDate;

        expect(instantToLocalDate(before, 'Europe/Vienna')).toBe('2026-07-26');
        expect(instantToLocalDate(after, 'Europe/Vienna')).toBe('2026-07-27');
    })
);
