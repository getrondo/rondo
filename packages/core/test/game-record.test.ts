import { expect, it } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { foldRecord } from '../src/record/fold-record';
import { nextTeams } from '../src/record/next-teams';
import { standingsOf } from '../src/record/standings';

import type { Entry, Pair } from '../src/record/interface/entry-body.interface';
import type { RecordedMatch } from '../src/record/interface/game-record.interface';
import type { EntryBodySchema } from '@rondo/contracts';

const teams = [1, 2, 3];

const said = (...rows: readonly (readonly [string, typeof EntryBodySchema.Type])[]): Entry[] =>
    rows.map(([by, body], index) => ({ id: `e${index}`, by, isAdmin: by === 'admin', body }));

const winner = (team: number): typeof EntryBodySchema.Type => ({ kind: 'winner', team });
const total = (playerId: string, goals: number): typeof EntryBodySchema.Type => ({ kind: 'total', playerId, goals });
const score = (matchId: string, pair: Pair, goals: Pair): typeof EntryBodySchema.Type => ({
    kind: 'score',
    matchId,
    teams: pair,
    goals,
    field: 1
});
const goal = (matchId: string, side: 0 | 1): typeof EntryBodySchema.Type => ({ kind: 'goal', matchId, teams: [1, 2], side, field: 1 });

const played = (id: string, pair: Pair, goals: Pair, field: 1 | 2 = 1): RecordedMatch => ({
    id,
    by: 'a',
    teams: pair,
    field,
    goals: [],
    score: goals,
    isFinal: true,
    leaves: null
});

it.effect('changes what somebody else said only after a second player agrees', () =>
    Effect.sync(() => {
        expect(foldRecord(said(['a', winner(1)], ['b', winner(2)]), teams)).toMatchObject({
            winner: 1,
            waiting: [{ by: 'b', body: { team: 2 } }]
        });
        expect(foldRecord(said(['a', winner(1)], ['b', winner(2)], ['b', winner(2)]), teams).winner).toBe(1);
        expect(foldRecord(said(['a', winner(1)], ['b', winner(2)], ['c', winner(2)]), teams)).toMatchObject({ winner: 2, waiting: [] });
        expect(foldRecord(said(['a', winner(1)], ['a', winner(2)]), teams).winner).toBe(2);
        expect(foldRecord(said(['a', winner(1)], ['admin', winner(3)]), teams)).toMatchObject({ winner: 3, waiting: [] });
    })
);

it.effect('stops waiting for a change that counts by now', () =>
    Effect.sync(() => {
        const asked = said(
            ['a', score('m1', [1, 2], [2, 1])],
            ['b', winner(2)],
            ['a', score('m2', [2, 3], [1, 0])],
            ['a', score('m3', [2, 1], [1, 0])]
        );
        expect(foldRecord(asked, teams)).toMatchObject({ winner: 2, waiting: [{ by: 'b' }] });
        expect(foldRecord([...asked, { id: 'yes', by: 'c', isAdmin: false, body: winner(2) }], teams)).toMatchObject({
            winner: 2,
            waiting: []
        });
    })
);

it.effect('believes a player about their own goals and asks a second player about the rest', () =>
    Effect.sync(() => {
        expect(foldRecord(said(['b', total('a', 3)], ['a', total('a', 1)]), teams).totals.get('a')).toBe(1);
        expect(foldRecord(said(['a', total('a', 1)], ['b', total('a', 3)]), teams)).toMatchObject({
            totals: new Map([['a', 1]]),
            waiting: [{ by: 'b' }]
        });
    })
);

it.effect('takes a lower total from the player and still adds goals a phone delivers later', () =>
    Effect.sync(() => {
        const credited = (index: number): Entry[] => [
            { id: `goal${index}`, by: 'b', isAdmin: false, body: goal('m1', 0) },
            {
                id: `credit${index}`,
                by: 'b',
                isAdmin: false,
                body: { kind: 'credit', goalId: `goal${index}`, scorerId: 'a', assistId: null }
            }
        ];
        const corrected: Entry[] = [...credited(1), ...credited(2), { id: 'own', by: 'a', isAdmin: false, body: total('a', 1) }];
        expect(foldRecord(corrected, teams).totals.get('a')).toBe(1);
        const later = [...corrected, ...credited(3)];
        expect(foldRecord(later, teams).totals.get('a')).toBe(3);
        expect(foldRecord([...later, { id: 'again', by: 'a', isAdmin: false, body: total('a', 1) }], teams).totals.get('a')).toBe(1);
    })
);

it.effect('takes the winner from the points and lets two players correct it', () =>
    Effect.sync(() => {
        const matches = said(['a', score('m1', [1, 2], [2, 1])], ['a', score('m2', [1, 3], [1, 1])]);
        expect(foldRecord(matches, teams).winner).toBe(1);
        expect(standingsOf([1, 2, 3], foldRecord(matches, teams).matches).map(({ team, points }) => [team, points])).toStrictEqual([
            [1, 4],
            [3, 1],
            [2, 0]
        ]);
        const doubted = [...matches, { id: 'x', by: 'b', isAdmin: false, body: winner(3) }];
        expect(foldRecord(doubted, teams)).toMatchObject({ winner: 1, waiting: [{ by: 'b' }] });
        expect(foldRecord([...doubted, { id: 'y', by: 'c', isAdmin: false, body: winner(3) }], teams).winner).toBe(3);
    })
);

it.effect('removes an own goal at once and the goal of another player after an agreement', () =>
    Effect.sync(() => {
        const goals = said(['a', goal('m1', 0)], ['b', goal('m1', 0)]);
        const remove: typeof EntryBodySchema.Type = { kind: 'remove', targetId: 'e1' };
        expect(foldRecord([...goals, { id: 'x', by: 'b', isAdmin: false, body: remove }], teams).matches[0]?.score).toStrictEqual([1, 0]);
        const asked = [...goals, { id: 'x', by: 'a', isAdmin: false, body: remove }];
        expect(foldRecord(asked, teams)).toMatchObject({ matches: [{ score: [2, 0] }], waiting: [{ by: 'a' }] });
        expect(foldRecord([...asked, { id: 'y', by: 'c', isAdmin: false, body: remove }], teams)).toMatchObject({
            matches: [{ score: [1, 0] }],
            waiting: []
        });
    })
);

it.effect('asks for another score when a goal arrives after the end of its match', () =>
    Effect.sync(() => {
        const late = said(['a', goal('m1', 0)], ['a', score('m1', [1, 2], [1, 0])], ['b', goal('m1', 1)]);
        const next = (by: string, body: typeof EntryBodySchema.Type): Entry => ({ id: `x-${by}`, by, isAdmin: false, body });
        expect(foldRecord(late, teams)).toMatchObject({ matches: [{ score: [1, 0] }], waiting: [{ by: 'b', body: { goals: [1, 1] } }] });
        expect(foldRecord([...late, next('b', goal('m1', 1))], teams).waiting).toMatchObject([{ body: { goals: [1, 2] } }]);
        expect(foldRecord([...late, next('c', score('m1', [1, 2], [1, 1]))], teams)).toMatchObject({
            matches: [{ score: [1, 1] }],
            waiting: []
        });
        // Both phones had seen the same goal, and the second one says so
        expect(foldRecord([...late, next('b', score('m1', [1, 2], [1, 0]))], teams).waiting).toStrictEqual([]);
        const undo = next('b', { kind: 'remove', targetId: 'e2' });
        expect(foldRecord([...late, undo], teams).waiting).toStrictEqual([]);
        expect(foldRecord([...late, next('a', { kind: 'decline', entryId: 'e2' }), undo], teams)).toMatchObject({
            matches: [{ score: [1, 0] }],
            waiting: []
        });
    })
);

it.effect('asks for another score when a goal is taken back after the end of its match', () =>
    Effect.sync(() => {
        const undo = (by: string, targetId: string, id = `undo-${targetId}`): Entry => ({
            id,
            by,
            isAdmin: by === 'admin',
            body: { kind: 'remove', targetId }
        });
        const ended = said(['a', goal('m1', 0)], ['b', score('m1', [1, 2], [1, 0])]);
        expect(foldRecord([...ended, undo('a', 'e0')], teams)).toMatchObject({
            matches: [{ score: [1, 0] }],
            waiting: [{ by: 'a', body: { goals: [0, 0] } }]
        });
        const byAdmin = said(['a', score('m1', [1, 2], [0, 0])], ['admin', goal('m1', 0)]);
        expect(foldRecord(byAdmin, teams).matches[0]?.score).toStrictEqual([1, 0]);
        expect(foldRecord([...byAdmin, undo('admin', 'e1')], teams).matches[0]?.score).toStrictEqual([0, 0]);
        const twoLate = said(['a', score('m1', [1, 2], [0, 0])], ['b', goal('m1', 0)], ['b', goal('m1', 0)]);
        expect(foldRecord([...twoLate, undo('b', 'e2')], teams).waiting).toMatchObject([{ by: 'b', body: { goals: [1, 0] } }]);
    })
);

it.effect('lets nobody end or remove a match against the goals of others alone', () =>
    Effect.sync(() => {
        const goals = said(['a', goal('m1', 0)], ['a', goal('m1', 0)]);
        const stale = foldRecord([...goals, { id: 'x', by: 'b', isAdmin: false, body: score('m1', [1, 2], [1, 0]) }], teams);
        expect(stale).toMatchObject({ matches: [{ score: [2, 0], isFinal: false }], waiting: [{ by: 'b' }] });
        const remove: Entry = { id: 'y', by: 'a', isAdmin: false, body: { kind: 'remove', targetId: 'm1' } };
        expect(foldRecord([...goals, remove], teams).matches).toHaveLength(0);
        expect(foldRecord([...goals, { id: 'z', by: 'b', isAdmin: false, body: goal('m1', 0) }, remove], teams)).toMatchObject({
            matches: [{ score: [3, 0] }],
            waiting: [{ by: 'a' }]
        });
    })
);

it.effect('forgets who left when a drawn match goes on', () =>
    Effect.sync(() => {
        const drawn = said(
            ['a', score('m1', [1, 2], [1, 1])],
            ['a', { kind: 'leaves', matchId: 'm1', team: 1 }],
            ['a', { kind: 'reopen', matchId: 'm1' }],
            ['b', score('m1', [1, 2], [2, 1])]
        );
        const { matches } = foldRecord(drawn, teams);
        const [match] = matches;
        expect(matches).toMatchObject([{ score: [2, 1], leaves: null }]);
        expect(isDefined(match) ? nextTeams({ teams, matches, match, rule: 'players_decide', fieldCount: 1 }) : null).toMatchObject({
            teams: [1, 3]
        });
    })
);

it.effect.prop(
    'counts every goal once, whatever the order and however often it arrives',
    { taps: Schema.Array(Schema.Struct({ by: Schema.Literals(['a', 'b']), side: Schema.Literals([0, 1]), order: Schema.Int })) },
    ({ taps }) =>
        Effect.sync(() => {
            const entries = taps.map(({ by, side, order }, index) => ({
                order,
                entry: { id: `g${index}`, by, isAdmin: false, body: goal('m1', side) }
            }));
            const delivered = [...entries, ...entries.map(({ entry, order }) => ({ entry, order: -order }))]
                .toSorted((left, right) => left.order - right.order)
                .map(({ entry }) => entry);
            const count = (side: 0 | 1) => taps.filter(tap => tap.side === side).length;
            expect(foldRecord(delivered, teams).matches[0]?.score ?? [0, 0]).toStrictEqual([count(0), count(1)]);
        })
);

it.effect('sends the loser off, whatever the draw rule', () =>
    Effect.sync(() => {
        const match = played('m1', [1, 2], [0, 1]);

        for (const rule of ['players_decide', 'until_loss', 'second_draw_leaves', 'longest_leaves', 'penalties', 'both_leave'] as const) {
            expect(nextTeams({ teams: [1, 2, 3], matches: [match], match, rule, fieldCount: 1 })).toStrictEqual({
                kind: 'pair',
                teams: [2, 3]
            });
        }
    })
);

it.effect('follows the draw rule of the game and asks when the rule cannot decide', () =>
    Effect.sync(() => {
        const first = played('m1', [1, 2], [1, 1]);
        const next = (rule: Parameters<typeof nextTeams>[0]['rule'], matches: readonly RecordedMatch[], playing = teams) =>
            nextTeams({ teams: playing, matches, match: matches.at(-1) ?? first, rule, fieldCount: 1 });
        expect(next('until_loss', [first])).toStrictEqual({ kind: 'play_on' });
        expect(next('players_decide', [first])).toStrictEqual({ kind: 'ask' });
        expect(next('players_decide', [{ ...first, leaves: 2 }])).toStrictEqual({ kind: 'pair', teams: [1, 3] });
        expect(next('second_draw_leaves', [first])).toStrictEqual({ kind: 'ask' });
        const second = [{ ...first, leaves: 2 }, played('m2', [1, 3], [0, 0])];
        expect(next('second_draw_leaves', second)).toStrictEqual({ kind: 'pair', teams: [3, 2] });
        expect(next('longest_leaves', second)).toStrictEqual({ kind: 'pair', teams: [3, 2] });
        expect(next('both_leave', [first], [1, 2, 3, 4])).toStrictEqual({ kind: 'pair', teams: [3, 4] });
    })
);

it.effect('fills two pitches from one bench', () =>
    Effect.sync(() => {
        const matches = [played('m1', [1, 2], [1, 0], 1), played('m2', [3, 4], [0, 2], 2)];
        expect(
            nextTeams({ teams: [1, 2, 3, 4, 5], matches, match: played('m1', [1, 2], [1, 0], 1), rule: 'players_decide', fieldCount: 2 })
        ).toStrictEqual({
            kind: 'pair',
            teams: [1, 5]
        });
    })
);
