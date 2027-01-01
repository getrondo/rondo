import type { EntryRowType } from '../../lineup/type/entry-row.type.ts';
import type { AliasIdType, PersonIdType } from '@rondo/contracts';

export interface ResolvedMemberInterface {
    readonly personId: PersonIdType | null;
    readonly tgUserId?: bigint;
    readonly aliasId?: AliasIdType;
    readonly resolvedBy: EntryRowType['resolvedBy'];
}
