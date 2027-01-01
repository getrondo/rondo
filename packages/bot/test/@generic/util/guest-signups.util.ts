import { DbService, signup } from '@rondo/db';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import type { SessionIdType } from '@rondo/contracts';

export const guestSignups = Effect.fn('test.guestSignups')(function* (sessionId: SessionIdType) {
    const db = yield* DbService;
    return yield* db
        .select({ id: signup.personId })
        .from(signup)
        .where(and(eq(signup.sessionId, sessionId), eq(signup.isGuest, true)));
});
