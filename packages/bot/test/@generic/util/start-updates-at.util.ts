import * as Effect from 'effect/Effect';

import { updates } from '../constant/updates.constant.ts';

export const startUpdatesAt = (updateId: number) =>
    Effect.sync(() => {
        updates.current = updateId;
    });
