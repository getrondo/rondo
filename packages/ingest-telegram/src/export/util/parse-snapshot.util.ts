import { isDefined } from '@rnw-community/shared';
import { SnapshotMessageSchema, SnapshotVotesSchema } from '@rondo/contracts';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { decodeSnapshotFiles } from './decode-snapshot-files.util.ts';
import { voteChoice } from './vote-choice.util.ts';

import type { SnapshotFilesInterface } from '../interface/snapshot-files.interface.ts';
import type { SnapshotVoteInterface, TelegramSnapshotInterface } from '@rondo/core';

const quotePollId = (line: string): string => line.replace(/"poll"\s*:\s*\{\s*"id"\s*:\s*(\d+)/u, '"poll":{"id":"$1"');

const decodeMessage = Schema.decodeEffect(Schema.fromJsonString(SnapshotMessageSchema));

const decodeVotes = Schema.decodeEffect(Schema.fromJsonString(SnapshotVotesSchema));

export const parseSnapshot = Effect.fn('IngestTelegram.parseSnapshot')(function* (files: SnapshotFilesInterface) {
    const { users, messages, ballots } = yield* decodeSnapshotFiles(files, line => decodeMessage(quotePollId(line)), decodeVotes);

    const pollByMessage = new Map(messages.flatMap(({ id, poll }) => (isDefined(poll) ? [[id, poll] as const] : [])));
    const votes = new Map<string, SnapshotVoteInterface>();

    for (const { message, votes: cast } of ballots) {
        const poll = pollByMessage.get(message);

        if (isDefined(poll)) {
            for (const { peer, options, date } of cast) {
                votes.set(`${poll.id}|${peer.user}`, {
                    pollId: poll.id,
                    userId: peer.user,
                    choice: voteChoice(poll.answers, options),
                    votedAt: date
                });
            }
        }
    }

    return {
        users,
        pollIdByMessage: new Map([...pollByMessage].map(([messageId, poll]) => [messageId, poll.id])),
        topicByMessage: new Map(messages.flatMap(({ id, topic }) => (isDefined(topic) ? [[id, topic] as const] : []))),
        votes: [...votes.values()]
    } satisfies TelegramSnapshotInterface;
});
