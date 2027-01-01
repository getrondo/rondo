import { expect, it } from '@effect/vitest';
import { BoardAnswerSchema, BoardRequestSchema, BoardViewSchema, EntryBodySchema, PhoneSchema, mostEntriesAtOnce } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { exchangeFixture } from '../@generic/util/exchange-fixture.util.ts';

const rawId = '00000000-0000-4000-8000-000000000001';
const id = testId.entry(rawId);
const personId = testId.person(rawId);
const matchId = testId.match('00000000-0000-4000-8000-000000000002');
const bodies = [
    { kind: 'winner', team: 0 },
    { kind: 'total', playerId: personId, goals: 99 },
    { kind: 'goal', matchId, teams: [1, 2], side: 0, field: 1 },
    { kind: 'credit', goalId: id, scorerId: null, assistId: null },
    { kind: 'score', matchId, teams: [1, 2], goals: [0, 3], field: 2 },
    { kind: 'reopen', matchId },
    { kind: 'leaves', matchId, team: 12 },
    { kind: 'remove', targetId: id },
    { kind: 'decline', entryId: id },
    { kind: 'outcome', matchId, teams: [1, 2], winner: 2, field: 1 }
] as const;
const board = {
    title: 'Match',
    me: personId,
    isAdmin: false,
    teams: [{ ordinal: 1, badge: 'red', name: 'A' }],
    players: [{ personId, name: 'B', team: null }],
    rules: { minutes: 8, goalLimit: null, drawRule: 'players_decide', winRule: 'winner_stays', fieldCount: 2 },
    entries: [{ id, by: personId, isAdmin: true, body: bodies[2] }]
};
const idle = { clock: { startedAt: null, spentMs: 0 }, pair: null };
const emptyPhone = { board: null, mark: null, pending: [], done: [], fields: [idle, idle] };
const tap = { id, happenedAt: 8_000_000_000_000, body: bodies[3] };
const request = { initData: '', gameId: 'short', mark: null, entries: [tap] };

it.effect.each(bodies)('keeps $kind entries readable in both directions', body =>
    Effect.gen(function* () {
        const result = yield* exchangeFixture(EntryBodySchema, body);
        expect(result.value).toStrictEqual(body);
        expect(JSON.stringify(result.wire)).toBe(JSON.stringify(body));
    })
);

it.effect('retains the request, board and both kinds of success response', () =>
    Effect.gen(function* () {
        for (const [current, fixture] of [
            [BoardRequestSchema, request],
            [BoardViewSchema, board],
            [BoardAnswerSchema, { mark: 'v', board }],
            [BoardAnswerSchema, { mark: 'v', board: null }]
        ] as const) {
            const result = yield* exchangeFixture(current, fixture);
            expect(result.value).toStrictEqual(fixture);
            expect(JSON.stringify(result.wire)).toBe(JSON.stringify(fixture));
        }
        expect(Schema.is(BoardAnswerSchema)({ board })).toBe(false);
        expect(Schema.is(BoardViewSchema)({ ...board, rules: { ...board.rules, drawRule: 'other' } })).toBe(false);
        expect(Schema.is(EntryBodySchema)({ ...bodies[2], side: 2 })).toBe(false);
    })
);

it.effect.prop(
    'preserves unsent taps, the running clock, undo history and null fields across a rollback',
    {
        mark: Schema.NullOr(Schema.String),
        spentMs: Schema.Int,
        pending: Schema.Array(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 99 })))
    },
    ({ mark, spentMs, pending }) =>
        Effect.gen(function* () {
            const clock = { startedAt: 1, spentMs };
            const fixture = {
                board,
                mark,
                pending: pending.map((goals, happenedAt) => ({ id, happenedAt, body: { ...bodies[1], goals } })),
                done: [
                    { kind: 'goal', goalId: id, team: 1, field: 2 },
                    { kind: 'end', matchId, teams: [1, 2], field: 1, clock }
                ],
                fields: [{ clock, pair: [1, 2] }, emptyPhone.fields[1]]
            };
            const result = yield* exchangeFixture(PhoneSchema, fixture);
            expect(result.value).toStrictEqual(fixture);
            expect(JSON.stringify(result.wire)).toBe(JSON.stringify(fixture));
        })
);

it.effect('caps the sent batch without capping the offline queue', () =>
    Effect.gen(function* () {
        expect(mostEntriesAtOnce).toBe(200);
        const pending = Array.from({ length: 201 }, () => tap);
        const result = yield* exchangeFixture(PhoneSchema, { ...emptyPhone, pending });
        expect(result.value).toStrictEqual({ ...emptyPhone, pending });
        expect(result.wire).toStrictEqual({ ...emptyPhone, pending });
        expect(Schema.is(BoardRequestSchema)({ ...request, entries: pending.slice(1) })).toBe(true);
        for (const entries of [pending, [{ ...tap, id: testId.entry('broken') }], [{ ...tap, happenedAt: -1 }]]) {
            expect(Schema.is(BoardRequestSchema)({ ...request, entries })).toBe(false);
        }
        expect(Schema.is(PhoneSchema)({ ...emptyPhone, pending: [null] })).toBe(false);
    })
);
