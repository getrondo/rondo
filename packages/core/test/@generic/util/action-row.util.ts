import { DbService, pendingAction } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import type { ActionIdType } from '@rondo/contracts';

export const actionRow = Effect.fn('test.actionRow')(function* (actionId: ActionIdType) {
    const db = yield* DbService;
    const [row] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));

    return row;
});
