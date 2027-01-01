import type { AliasType } from '../../person/type/alias.type.ts';
import type { PersonIdType } from '@rondo/contracts';

export interface DirectoryInterface {
    readonly personIdByAccount: ReadonlyMap<bigint, PersonIdType>;
    readonly accountByHandle: ReadonlyMap<string, bigint>;
    readonly aliasByNorm: ReadonlyMap<string, AliasType>;
}
