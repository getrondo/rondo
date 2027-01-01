import type { AliasGameInterface } from './alias-game.interface.ts';
import type { EvidenceEntryInterface } from './evidence-entry.interface.ts';
import type { VoteEvidenceInterface } from './vote-evidence.interface.ts';
import type { AliasIdType } from '@rondo/contracts';

export interface LinkEvidenceInterface extends VoteEvidenceInterface {
    readonly sharedTimelines: ReadonlyMap<AliasIdType, readonly AliasGameInterface[]>;
    readonly entries: readonly EvidenceEntryInterface[];
}
