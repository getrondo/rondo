import { teamDraft, type DbService } from '@rondo/db';
import { eq } from 'drizzle-orm';

import type { SessionIdType } from '@rondo/contracts';

export const markRosterChanged = (db: DbService['Service'], sessionId: SessionIdType, now: Date) =>
    db.update(teamDraft).set({ changedAt: now }).where(eq(teamDraft.sessionId, sessionId));
