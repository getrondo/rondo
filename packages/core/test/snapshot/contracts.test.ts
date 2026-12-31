import { expect, it } from '@effect/vitest';
import { SnapshotMessageSchema, SnapshotUsersSchema, SnapshotVotesSchema } from '@rondo/contracts';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { exchangeFixture } from '../@generic/util/exchange-fixture.util.ts';

const votedAt = new Date('2026-03-01T10:00:00.000Z');

it.effect('preserves nullable account fields, poll identifiers and dated ballots in exported files', () =>
    Effect.gen(function* () {
        const users = [{ id: 7, first: null, last: null, username: null, bot: false, deleted: true, member: false }];
        const message = { id: 3, topic: null, poll: { id: '9007199254740993', answers: [{ option: 'AA', text: '+' }] } };
        const votes = { message: 3, votes: [{ peer: { user: 7 }, options: ['AA'], date: '2026-03-01T10:00:00.000Z' }] };
        for (const [current, fixture] of [
            [SnapshotUsersSchema, users],
            [SnapshotMessageSchema, message],
            [SnapshotMessageSchema, { id: 4 }],
            [SnapshotVotesSchema, votes]
        ] as const) {
            const result = yield* exchangeFixture(current, fixture);
            const dated = { message: 3, votes: [{ ...votes.votes[0], date: votedAt }] };
            expect(result.value).toStrictEqual(fixture === votes ? dated : fixture);
            expect(JSON.stringify(result.wire)).toBe(JSON.stringify(fixture));
        }
        expect(Schema.is(SnapshotUsersSchema)(users[0])).toBe(false);
        expect(Schema.is(SnapshotMessageSchema)({ ...message, topic: '1' })).toBe(false);
        const invalid = yield* Effect.isFailure(
            Schema.decodeUnknownEffect(SnapshotVotesSchema)({ message: 3, votes: [{ ...votes.votes[0], date: 1 }] })
        );
        expect(invalid).toBe(true);
    })
);
