import * as Effect from 'effect/Effect';

import type { conversation } from './conversation.util.ts';

export const walkManual = (admin: ReturnType<typeof conversation>, labels: readonly string[]) =>
    Effect.all(
        Array.from(labels, label => admin.tap(label)),
        { concurrency: 1 }
    );
