import type { DraftStateSchema } from '@rondo/contracts';

export interface DraftRowInterface {
    readonly sessionId: string;
    readonly communityId: string;
    readonly version: number;
    readonly state: typeof DraftStateSchema.Type;
    readonly proposedAt: Date | null;
    readonly changedAt: Date | null;
    readonly notifiedAt: Date | null;
    readonly publishedAt: Date | null;
}
