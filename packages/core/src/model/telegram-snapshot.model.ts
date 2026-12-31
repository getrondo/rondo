import type { SnapshotUsersSchema } from '@rondo/contracts';

type SnapshotUser = (typeof SnapshotUsersSchema.Type)[number];
export type VoteChoice = 'yes' | 'no' | 'other';

export interface SnapshotVote {
    readonly pollId: string;
    readonly userId: number;
    readonly choice: VoteChoice;
    readonly votedAt: Date;
}

export interface TelegramSnapshot {
    readonly users: ReadonlyMap<number, SnapshotUser>;
    readonly pollIdByMessage: ReadonlyMap<number, string>;
    readonly topicByMessage?: ReadonlyMap<number, number>;
    readonly votes: readonly SnapshotVote[];
}
