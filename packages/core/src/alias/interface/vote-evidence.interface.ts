import type { AliasGameInterface } from './alias-game.interface.ts';
import type { SquadInterface } from './squad.interface.ts';
import type { AliasIdType, SessionIdType, PersonIdType } from '@rondo/contracts';

export interface VoteEvidenceInterface {
    readonly squads: readonly SquadInterface[];
    readonly timelines: ReadonlyMap<AliasIdType, readonly AliasGameInterface[]>;
    readonly gamesUnderOtherName: (personId: PersonIdType, aliasId: AliasIdType) => ReadonlySet<SessionIdType>;
}
