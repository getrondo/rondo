import type { AliasType } from '../../person/type/alias.type.ts';

export interface DirectoryInterface {
    readonly personIdByAccount: ReadonlyMap<bigint, string>;
    readonly accountByHandle: ReadonlyMap<string, bigint>;
    readonly aliasByNorm: ReadonlyMap<string, AliasType>;
}
