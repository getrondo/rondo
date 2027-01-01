import type { AliasIdType, SessionIdType, PersonIdType } from '@rondo/contracts';
export interface VoteMatchInterface {
    readonly aliasId: AliasIdType;
    readonly personId: PersonIdType;
    readonly sessionIds: readonly SessionIdType[];
    readonly games: number;
    readonly shared: number;
    readonly score: number;
    readonly margin: number;
    readonly mutual: boolean;
    readonly conflict: boolean;
}
