import type { EntryRowType } from '../lineup/type/entry-row.type.ts';
import type { AliasType } from '../person/type/alias.type.ts';

export interface Directory {
    readonly personIdByAccount: ReadonlyMap<bigint, string>;
    readonly accountByHandle: ReadonlyMap<string, bigint>;
    readonly aliasByNorm: ReadonlyMap<string, AliasType>;
}

export interface ResolvedMember {
    readonly personId: string | null;
    readonly tgUserId?: bigint;
    readonly aliasId?: string;
    readonly resolvedBy: EntryRowType['resolvedBy'];
}

export interface SeenAlias {
    readonly alias: string;
    readonly aliasNorm: string;
    readonly kind: 'nickname' | 'self';
    readonly personName: string | null;
    readonly occurrences: number;
    readonly firstSeenAt: Date;
    readonly lastSeenAt: Date;
}
