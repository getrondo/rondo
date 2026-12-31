import type { lineupEntry, personAlias } from '@rondo/db';

export interface EvidenceEntryInterface {
    readonly id: string;
    readonly sessionId: string;
    readonly aliasId: string | null;
    readonly personId: string | null;
    readonly resolvedBy: (typeof lineupEntry.$inferSelect)['resolvedBy'];
    readonly kind: (typeof personAlias.$inferSelect)['kind'] | null;
    readonly isMain: boolean;
    readonly date: string;
}
