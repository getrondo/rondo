import type { VoteChoiceEnum } from '@rondo/contracts';

export interface SnapshotVoteInterface {
    readonly pollId: string;
    readonly userId: number;
    readonly choice: VoteChoiceEnum;
    readonly votedAt: Date;
}
