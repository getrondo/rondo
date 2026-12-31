import { DbService, pendingAction } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

export const actionRow = Effect.fn('test.actionRow')(function* (actionId: string) {
    const db = yield* DbService;
    const [row] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));

    return row;
});
