import { teamDraft } from '@rondo/db';
import { eq, and } from 'drizzle-orm';

import type { SessionIdType } from '@rondo/contracts';

export const ownPublish = (sessionId: SessionIdType, token: string) =>
    and(eq(teamDraft.sessionId, sessionId), eq(teamDraft.publishToken, token));
