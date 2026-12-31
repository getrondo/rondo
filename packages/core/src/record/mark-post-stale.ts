import { gamePost } from '@rondo/db/schema/play.schema';
import { Db } from '@rondo/db/service/db.service';
import { and, eq, isNotNull } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

// In the same transaction as the change, so that a post whose edit never leaves is repaired by the next run of the jobs
export const markPostStale = Effect.fn('Core.markPostStale')(function* (sessionId: string) {
    const db = yield* Db;
    yield* db
        .update(gamePost)
        .set({ shown: null })
        .where(and(eq(gamePost.sessionId, sessionId), isNotNull(gamePost.shown)));
});
