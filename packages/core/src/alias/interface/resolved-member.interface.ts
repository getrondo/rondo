import type { EntryRowType } from '../../lineup/type/entry-row.type.ts';

export interface ResolvedMemberInterface {
    readonly personId: string | null;
    readonly tgUserId?: bigint;
    readonly aliasId?: string;
    readonly resolvedBy: EntryRowType['resolvedBy'];
}
