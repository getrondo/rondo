import type { AliasGameInterface } from './alias-game.interface.ts';
import type { SquadInterface } from './squad.interface.ts';

export interface VoteEvidenceInterface {
    readonly squads: readonly SquadInterface[];
    readonly timelines: ReadonlyMap<string, readonly AliasGameInterface[]>;
    readonly gamesUnderOtherName: (personId: string, aliasId: string) => ReadonlySet<string>;
}
