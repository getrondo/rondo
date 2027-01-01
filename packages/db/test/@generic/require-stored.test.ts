import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { requireStored } from '../../src/index.ts';

it.effect('a missing returned row is a defect at the write', () =>
    Effect.gen(function* () {
        const rows: { readonly id: string }[] = [];
        const exit = yield* Effect.exit(requireStored(rows[0]?.id));

        expect(Exit.hasDies(exit)).toBe(true);
        const stored = yield* requireStored('stored');
        expect(stored).toBe('stored');
    })
);
