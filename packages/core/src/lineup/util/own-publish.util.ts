import { teamDraft } from '@rondo/db';
import { eq, and } from 'drizzle-orm';

export const ownPublish = (sessionId: string, token: string) => and(eq(teamDraft.sessionId, sessionId), eq(teamDraft.publishToken, token));
