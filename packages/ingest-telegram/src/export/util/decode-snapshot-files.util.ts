import { isNotEmptyString } from '@rnw-community/shared';
import { SnapshotUsersSchema } from '@rondo/contracts';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { mergeUsers } from './merge-users.util.ts';

import type { SnapshotFilesInterface } from '../interface/snapshot-files.interface.ts';

const linesOf = (file: string): string[] => file.split('\n').filter(line => isNotEmptyString(line.trim()));

const decodeUsers = Schema.decodeEffect(Schema.fromJsonString(SnapshotUsersSchema));

export const decodeSnapshotFiles = Effect.fn('IngestTelegram.decodeSnapshotFiles')(function* <Message, Ballot>(
    files: SnapshotFilesInterface,
    decodeMessage: (line: string) => Effect.Effect<Message, Schema.SchemaError>,
    decodeVotes: (line: string) => Effect.Effect<Ballot, Schema.SchemaError>
) {
    const people = [];

    for (const file of files.users) {
        const batch = yield* decodeUsers(file);
        people.push(batch);
    }

    const messages: Message[] = [];

    for (const line of linesOf(files.messages)) {
        const decoded = yield* decodeMessage(line);
        messages.push(decoded);
    }

    const ballots: Ballot[] = [];

    for (const line of files.votes.flatMap(file => linesOf(file))) {
        const ballot = yield* decodeVotes(line);
        ballots.push(ballot);
    }

    return { users: mergeUsers(people.flat()), messages, ballots };
});
