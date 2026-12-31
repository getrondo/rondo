import * as Effect from 'effect/Effect';

import { chunks } from './chunks.util.ts';

export const insertMany = <Row, Failure, Requirements>(
    rows: readonly Row[],
    insert: (batch: Row[]) => Effect.Effect<unknown, Failure, Requirements>
) =>
    Effect.gen(function* () {
        for (const batch of chunks(rows)) {
            yield* insert(batch);
        }
    });
