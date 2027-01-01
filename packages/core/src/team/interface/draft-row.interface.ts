import type { DraftStateSchema } from '@rondo/contracts';
import type { teamDraft } from '@rondo/db';

export interface DraftRowInterface extends Readonly<
    Pick<typeof teamDraft.$inferSelect, 'sessionId' | 'communityId' | 'version' | 'proposedAt' | 'changedAt' | 'notifiedAt' | 'publishedAt'>
> {
    readonly state: typeof DraftStateSchema.Type;
}
