import type { lineupEntry, personAlias } from '@rondo/db';

export interface EvidenceEntryInterface extends Readonly<
    Pick<typeof lineupEntry.$inferSelect, 'id' | 'sessionId' | 'aliasId' | 'personId' | 'resolvedBy'>
> {
    readonly kind: (typeof personAlias.$inferSelect)['kind'] | null;
    readonly isMain: boolean;
    readonly date: string;
}
