import { isNotEmptyArray } from '@rnw-community/shared';
import { DbService, auditLog } from '@rondo/db';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { recordAudit } from '../audit/record-audit';

const action = 'poll.left_open';

export const claimOpenPollNotice = Effect.fn('Core.claimOpenPollNotice')(function* (communityId: string, sessionId: string) {
    const db = yield* DbService;
    return yield* db.withCommunityLock(
        { id: communityId },
        Effect.gen(function* () {
            const told = yield* db
                .select({ id: auditLog.id })
                .from(auditLog)
                .where(and(eq(auditLog.entityType, 'session'), eq(auditLog.entityId, sessionId), eq(auditLog.action, action)));

            if (isNotEmptyArray(told)) {
                return false;
            }

            yield* recordAudit({ communityId, actorPersonId: null, action, entityType: 'session', entityId: sessionId });

            return true;
        })
    );
});
