import type { SnapshotVoteInterface } from './snapshot-vote.interface.ts';
import type { SnapshotUsersSchema } from '@rondo/contracts';

type SnapshotUser = (typeof SnapshotUsersSchema.Type)[number];

export interface TelegramSnapshotInterface {
    readonly users: ReadonlyMap<number, SnapshotUser>;
    readonly pollIdByMessage: ReadonlyMap<number, string>;
    readonly topicByMessage?: ReadonlyMap<number, number>;
    readonly votes: readonly SnapshotVoteInterface[];
}
