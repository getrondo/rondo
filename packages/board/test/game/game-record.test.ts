import { expect, it } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { type EntryBodySchema, DrawRuleEnum, WinRuleEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { nextTeams } from '../../src/game/util/next-teams.util.ts';
import { foldRecord, standingsOf, type EntryType, type PairType, type RecordedMatchInterface } from '../../src/index.ts';

const teams = [1, 2, 3];

const said = (...rows: readonly (readonly [string, typeof EntryBodySchema.Type])[]): EntryType[] =>
    rows.map(([by, body], index) => ({ id: testId.entry(`e${index}`), by: testId.person(by), isAdmin: by === 'admin', body }));

const winner = (team: number): typeof EntryBodySchema.Type => ({ kind: 'winner', team });
const total = (playerId: string, goals: number): typeof EntryBodySchema.Type => ({
    kind: 'total',
    playerId: testId.person(playerId),
    goals
});
const score = (matchId: string, pair: PairType, goals: PairType): typeof EntryBodySchema.Type => ({
    kind: 'score',
    matchId: testId.match(matchId),
    teams: pair,
    goals,
    field: 1
});
const goal = (matchId: string, side: 0 | 1): typeof EntryBodySchema.Type => ({
    kind: 'goal',
    matchId: testId.match(matchId),
    teams: [1, 2],
    side,
    field: 1
});

const played = (id: string, pair: PairType, goals: PairType): RecordedMatchInterface => ({
    id: testId.match(id),
    by: testId.person('a'),
    teams: pair,
    field: 1,
    goals: [],
    score: goals,
    isFinal: true,
    leaves: null
});

const credited = (index: number): EntryType[] => [
    { id: testId.entry(`goal${index}`), by: testId.person('b'), isAdmin: false, body: goal('m1', 0) },
    {
        id: testId.entry(`credit${index}`),
        by: testId.person('b'),
        isAdmin: false,
        body: { kind: 'credit', goalId: testId.entry(`goal${index}`), scorerId: testId.person('a'), assistId: null }
    }
];

const correction = (by: string, body: typeof EntryBodySchema.Type): EntryType => ({
    id: testId.entry(`x-${by}`),
    by: testId.person(by),
    isAdmin: false,
    body
});

const removal = (by: string, targetId: string, id = `undo-${targetId}`): EntryType => ({
    id: testId.entry(id),
    by: testId.person(by),
    isAdmin: by === 'admin',
    body: { kind: 'remove', targetId: testId.entry(targetId) }
});

it.effect('releases the pitch when a new winner-only match supersedes a live score', () =>
    Effect.sync(() => {
        const entries = said(
            ['a', goal('live', 0)],
            ['a', { kind: 'outcome', matchId: testId.match('new'), teams: [1, 3], winner: 3, field: 1 }]
        );
        const record = foldRecord(entries, teams);
        expect(record.active.size).toBe(0);
        expect(record.matches.map(match => match.id)).toStrictEqual([testId.match('live'), testId.match('new')]);
    })
);

it.effect('derives the two-team winner from the score in either entry order', () =>
    Effect.sync(() => {
        const result = score('m1', [1, 2], [4, 7]);
        expect(foldRecord(said(['a', winner(1)], ['b', result]), [1, 2])).toMatchObject({ winner: 2, waiting: [] });
        expect(foldRecord(said(['a', result], ['b', winner(1)]), [1, 2])).toMatchObject({ winner: 2, waiting: [] });
        expect(foldRecord(said(['a', winner(2)], ['b', score('m1', [1, 2], [7, 7])]), [1, 2]).winner).toBe(0);
    })
);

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

it.effect('stops waiting for a winner once matches decide the table', () =>
    Effect.sync(() => {
        const asked = said(
            ['a', score('m1', [1, 2], [2, 1])],
            ['b', winner(2)],
            ['a', score('m2', [2, 3], [1, 0])],
            ['a', score('m3', [2, 1], [1, 0])]
        );
        expect(foldRecord(asked, teams)).toMatchObject({ winner: 2, waiting: [] });
        expect(
            foldRecord([...asked, { id: testId.entry('yes'), by: testId.person('c'), isAdmin: false, body: winner(2) }], teams)
        ).toMatchObject({
            winner: 2,
            waiting: []
        });
    })
);

it.effect('believes a player about their own goals and asks a second player about the rest', () =>
    Effect.sync(() => {
        expect(foldRecord(said(['b', total('a', 3)], ['a', total('a', 1)]), teams).totals.get(testId.person('a'))).toBe(1);
        expect(foldRecord(said(['a', total('a', 1)], ['b', total('a', 3)]), teams)).toMatchObject({
            totals: new Map([['a', 1]]),
            waiting: [{ by: 'b' }]
        });
    })
);

it.effect('takes a lower total from the player and still adds goals a phone delivers later', () =>
    Effect.sync(() => {
        const corrected: EntryType[] = [
            ...credited(1),
            ...credited(2),
            { id: testId.entry('own'), by: testId.person('a'), isAdmin: false, body: total('a', 1) }
        ];
        expect(foldRecord(corrected, teams).totals.get(testId.person('a'))).toBe(1);
        const later = [...corrected, ...credited(3)];
        expect(foldRecord(later, teams).totals.get(testId.person('a'))).toBe(3);
        expect(
            foldRecord(
                [...later, { id: testId.entry('again'), by: testId.person('a'), isAdmin: false, body: total('a', 1) }],
                teams
            ).totals.get(testId.person('a'))
        ).toBe(1);
    })
);

it.effect('keeps three teams level when only the third win has a score', () =>
    Effect.sync(() => {
        const four = [1, 2, 3, 4];
        const blue = { kind: 'score', matchId: testId.match('blue'), teams: [2, 4], field: 2, goals: [2, 0] } as const;
        const mixed = foldRecord(
            said(
                ['a', { kind: 'outcome', matchId: testId.match('red'), teams: [1, 2], winner: 1, field: 1 }],
                ['a', { kind: 'outcome', matchId: testId.match('green'), teams: [3, 4], winner: 3, field: 2 }],
                ['a', blue]
            ),
            four
        );
        expect(mixed.winner).toBeNull();
        expect(standingsOf(four, mixed.matches).map(row => [row.team, row.points])).toStrictEqual([
            [1, 3],
            [2, 3],
            [3, 3],
            [4, 0]
        ]);
        const complete = foldRecord(
            said(
                ['a', score('red', [1, 2], [1, 0])],
                ['a', { kind: 'score', matchId: testId.match('green'), teams: [3, 4], field: 2, goals: [1, 0] }],
                ['a', blue]
            ),
            four
        );
        expect(complete.winner).toBe(2);
    })
);

it.effect('uses the table over an earlier vote and counts only known goals', () =>
    Effect.sync(() => {
        const entries = said(
            ['a', winner(3)],
            ['b', { kind: 'outcome', matchId: testId.match('m1'), teams: [1, 2], winner: 2, field: 1 }],
            ['b', { kind: 'outcome', matchId: testId.match('m2'), teams: [2, 3], winner: 0, field: 1 }],
            ['c', score('m3', [1, 3], [2, 1])]
        );
        const record = foldRecord(entries, teams);
        expect(record.winner).toBe(2);
        expect(record.matches.map(match => match.score)).toStrictEqual([null, null, [2, 1]]);
        expect(standingsOf(teams, record.matches)).toStrictEqual([
            { team: 2, played: 2, hasAllScores: false, points: 4, scored: 0, missed: 0 },
            { team: 1, played: 2, hasAllScores: false, points: 3, scored: 2, missed: 1 },
            { team: 3, played: 2, hasAllScores: false, points: 1, scored: 1, missed: 2 }
        ]);
        const asked = [...entries, removal('a', 'm1')];
        expect(foldRecord(asked, teams).waiting).toHaveLength(1);
        expect(foldRecord([...asked, removal('c', 'm1', 'agreed')], teams).matches).toHaveLength(2);
    })
);

it.effect('removes an own goal at once and the goal of another player after an agreement', () =>
    Effect.sync(() => {
        const goals = said(['a', goal('m1', 0)], ['b', goal('m1', 0)]);
        const remove: typeof EntryBodySchema.Type = { kind: 'remove', targetId: testId.entry('e1') };
        expect(
            foldRecord([...goals, { id: testId.entry('x'), by: testId.person('b'), isAdmin: false, body: remove }], teams).matches[0]?.score
        ).toStrictEqual([1, 0]);
        const asked = [...goals, { id: testId.entry('x'), by: testId.person('a'), isAdmin: false, body: remove }];
        expect(foldRecord(asked, teams)).toMatchObject({ matches: [{ score: [2, 0] }], waiting: [{ by: 'a' }] });
        expect(
            foldRecord([...asked, { id: testId.entry('y'), by: testId.person('c'), isAdmin: false, body: remove }], teams)
        ).toMatchObject({
            matches: [{ score: [1, 0] }],
            waiting: []
        });
    })
);

it.effect('asks for another score when a goal arrives after the end of its match', () =>
    Effect.sync(() => {
        const late = said(['a', goal('m1', 0)], ['a', score('m1', [1, 2], [1, 0])], ['b', goal('m1', 1)]);
        expect(foldRecord(late, teams)).toMatchObject({ matches: [{ score: [1, 0] }], waiting: [{ by: 'b', body: { goals: [1, 1] } }] });
        expect(foldRecord([...late, correction('b', goal('m1', 1))], teams).waiting).toMatchObject([{ body: { goals: [1, 2] } }]);
        expect(foldRecord([...late, correction('c', score('m1', [1, 2], [1, 1]))], teams)).toMatchObject({
            matches: [{ score: [1, 1] }],
            waiting: []
        });
        // Both phones had seen the same goal, and the second one says so
        expect(foldRecord([...late, correction('b', score('m1', [1, 2], [1, 0]))], teams).waiting).toStrictEqual([]);
        const undo = correction('b', { kind: 'remove', targetId: testId.entry('e2') });
        expect(foldRecord([...late, undo], teams).waiting).toStrictEqual([]);
        expect(foldRecord([...late, correction('a', { kind: 'decline', entryId: testId.entry('e2') }), undo], teams)).toMatchObject({
            matches: [{ score: [1, 0] }],
            waiting: []
        });
    })
);

it.effect('asks for another score when a goal is taken back after the end of its match', () =>
    Effect.sync(() => {
        const ended = said(['a', goal('m1', 0)], ['b', score('m1', [1, 2], [1, 0])]);
        expect(foldRecord([...ended, removal('a', 'e0')], teams)).toMatchObject({
            matches: [{ score: [1, 0] }],
            waiting: [{ by: 'a', body: { goals: [0, 0] } }]
        });
        const byAdmin = said(['a', score('m1', [1, 2], [0, 0])], ['admin', goal('m1', 0)]);
        expect(foldRecord(byAdmin, teams).matches[0]?.score).toStrictEqual([1, 0]);
        expect(foldRecord([...byAdmin, removal('admin', 'e1')], teams).matches[0]?.score).toStrictEqual([0, 0]);
        const twoLate = said(['a', score('m1', [1, 2], [0, 0])], ['b', goal('m1', 0)], ['b', goal('m1', 0)]);
        expect(foldRecord([...twoLate, removal('b', 'e2')], teams).waiting).toMatchObject([{ by: 'b', body: { goals: [1, 0] } }]);
    })
);

it.effect('lets nobody end or remove a match against the goals of others alone', () =>
    Effect.sync(() => {
        const goals = said(['a', goal('m1', 0)], ['a', goal('m1', 0)]);
        const stale = foldRecord(
            [...goals, { id: testId.entry('x'), by: testId.person('b'), isAdmin: false, body: score('m1', [1, 2], [1, 0]) }],
            teams
        );
        expect(stale).toMatchObject({ matches: [{ score: [2, 0], isFinal: false }], waiting: [{ by: 'b' }] });
        const remove: EntryType = {
            id: testId.entry('y'),
            by: testId.person('a'),
            isAdmin: false,
            body: { kind: 'remove', targetId: testId.match('m1') }
        };
        expect(foldRecord([...goals, remove], teams).matches).toHaveLength(0);
        expect(
            foldRecord([...goals, { id: testId.entry('z'), by: testId.person('b'), isAdmin: false, body: goal('m1', 0) }, remove], teams)
        ).toMatchObject({
            matches: [{ score: [3, 0] }],
            waiting: [{ by: 'a' }]
        });
    })
);

it.effect('forgets who left when a drawn match goes on', () =>
    Effect.sync(() => {
        const drawn = said(
            ['a', score('m1', [1, 2], [1, 1])],
            ['a', { kind: 'leaves', matchId: testId.match('m1'), team: 1 }],
            ['a', { kind: 'reopen', matchId: testId.match('m1') }],
            ['b', score('m1', [1, 2], [2, 1])]
        );
        const { matches } = foldRecord(drawn, teams);
        const [match] = matches;
        expect(matches).toMatchObject([{ score: [2, 1], leaves: null }]);
        expect(
            isDefined(match) ? nextTeams({ busy: [], teams, matches, match, rule: DrawRuleEnum.PLAYERS_DECIDE, fieldCount: 1 }) : null
        ).toMatchObject({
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
                entry: { id: testId.entry(`g${index}`), by: testId.person(by), isAdmin: false, body: goal('m1', side) }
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

        for (const rule of Object.values(DrawRuleEnum)) {
            expect(nextTeams({ busy: [], teams: [1, 2, 3], matches: [match], match, rule, fieldCount: 1 })).toStrictEqual({
                kind: 'pair',
                teams: [2, 3]
            });
        }
    })
);

it.effect('follows the draw rule of the game and asks when the rule cannot decide', () =>
    Effect.sync(() => {
        const first = played('m1', [1, 2], [1, 1]);
        const next = (rule: Parameters<typeof nextTeams>[0]['rule'], matches: readonly RecordedMatchInterface[], playing = teams) =>
            nextTeams({ busy: [], teams: playing, matches, match: matches.at(-1) ?? first, rule, fieldCount: 1 });
        expect(next(DrawRuleEnum.UNTIL_LOSS, [first], [1, 2])).toStrictEqual({ kind: 'play_on' });
        expect(next(DrawRuleEnum.UNTIL_LOSS, [first])).toStrictEqual({ kind: 'play_on' });
        expect(next(DrawRuleEnum.PLAYERS_DECIDE, [first])).toStrictEqual({ kind: 'ask' });
        expect(next(DrawRuleEnum.PLAYERS_DECIDE, [{ ...first, leaves: 2 }])).toStrictEqual({ kind: 'pair', teams: [1, 3] });
        expect(next(DrawRuleEnum.SECOND_DRAW_LEAVES, [first])).toStrictEqual({ kind: 'ask' });
        const second = [{ ...first, leaves: 2 }, played('m2', [1, 3], [0, 0])];
        expect(next(DrawRuleEnum.SECOND_DRAW_LEAVES, second)).toStrictEqual({ kind: 'pair', teams: [3, 2] });
        expect(next(DrawRuleEnum.LONGEST_LEAVES, second)).toStrictEqual({ kind: 'pair', teams: [3, 2] });
        expect(next(DrawRuleEnum.BOTH_LEAVE, [first], [1, 2, 3, 4])).toStrictEqual({ kind: 'pair', teams: [3, 4] });
    })
);

it.effect('fills two pitches from one bench', () =>
    Effect.sync(() => {
        const matches = [played('m1', [1, 2], [1, 0]), { ...played('m2', [3, 4], [0, 2]), field: 2 as const }];
        expect(
            nextTeams({
                teams: [1, 2, 3, 4, 5],
                matches,
                match: played('m1', [1, 2], [1, 0]),
                rule: DrawRuleEnum.PLAYERS_DECIDE,
                busy: [3, 4],
                fieldCount: 2
            })
        ).toStrictEqual({
            kind: 'pair',
            teams: [1, 5]
        });
    })
);

it.effect('ignores every draw rule in round robin and breaks a winning run on a draw', () =>
    Effect.sync(() => {
        const draw = played('draw', [1, 2], [0, 0]);
        const win = played('win', [3, 1], [0, 2]);
        for (const rule of Object.values(DrawRuleEnum)) {
            expect(
                nextTeams({ busy: [], teams, matches: [draw], match: draw, rule, fieldCount: 1, winRule: WinRuleEnum.ROUND_ROBIN })
            ).toStrictEqual({
                kind: 'pair',
                teams: [3, 1]
            });
            expect(
                nextTeams({ busy: [], teams, matches: [draw, win], match: win, rule, fieldCount: 1, winRule: WinRuleEnum.TWO_IN_A_ROW })
            ).toStrictEqual({ kind: 'pair', teams: [1, 2] });
        }
    })
);
