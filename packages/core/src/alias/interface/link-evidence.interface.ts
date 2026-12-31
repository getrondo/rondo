import type { AliasGameInterface } from './alias-game.interface.ts';
import type { EvidenceEntryInterface } from './evidence-entry.interface.ts';
import type { VoteEvidenceInterface } from './vote-evidence.interface.ts';

export interface LinkEvidenceInterface extends VoteEvidenceInterface {
    readonly sharedTimelines: ReadonlyMap<string, readonly AliasGameInterface[]>;
    readonly entries: readonly EvidenceEntryInterface[];
}
