import type { VoteChoiceType } from '../type/vote-choice.type.ts';

export interface SnapshotVoteInterface {
    readonly pollId: string;
    readonly userId: number;
    readonly choice: VoteChoiceType;
    readonly votedAt: Date;
}
