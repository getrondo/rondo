import { describe, it, expect } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { testId } from '@rondo/contracts/testing';
import { matchSet, type SquadInterface, type AliasGameInterface, matchSegments, indexVotes, suggestLinks, isCertainSet } from '@rondo/core';
import * as Option from 'effect/Option';

import type { PersonIdType, SessionIdType } from '@rondo/contracts';

const accountsOf = (found: ReturnType<typeof matchSet>): readonly string[] =>
    found.pipe(
        Option.map(({ personIds }) => personIds),
        Option.getOrElse((): readonly string[] => [])
    );

const dayOf = (day: number): string => new Date(Date.UTC(2025, 0, 1) + day * 24 * 60 * 60_000).toISOString().slice(0, 10);

const squadsOf = (days: readonly number[], yesOn: (day: number) => readonly string[]): SquadInterface[] =>
    days.map(day => ({ sessionId: testId.session(`g${day}`), date: dayOf(day), yes: new Set(yesOn(day).map(id => testId.person(id))) }));

const range = (from: number, count: number): number[] => Array.from({ length: count }, (_, index) => from + index);

const certain = (
    squads: readonly SquadInterface[],
    daysByAlias: Readonly<Record<string, readonly number[]>>,
    otherGames: ReadonlySet<SessionIdType> = new Set()
) => {
    const timelines = new Map(
        Object.entries(daysByAlias).map(([aliasId, days]) => [
            testId.alias(aliasId),
            squads
                .filter(({ sessionId }) => days.includes(Number(sessionId.slice(1))))
                .map((squad): AliasGameInterface => Object.assign(squad, { players: 1 }))
        ])
    );
    const evidence = {
        squads,
        timelines,
        gamesUnderOtherName: () => otherGames
    };

    return (aliasId: string) =>
        matchSegments(indexVotes(evidence), testId.alias(aliasId)).matches.map(
            ({ personId, sessionIds }) => [personId, sessionIds.length] as const
        );
};

const everyone = (days: number, playerOn: (day: number) => string | null) =>
    certain(
        squadsOf(range(0, days), day => [playerOn(day)].filter(personId => isDefined(personId))),
        { gonzo: range(0, days) }
    );

const playersByDay = (day: number) => (day < 3 ? ['p2'] : ['p1', 'p2']);

const playersOn = (day: number): number => (day % 3 === 0 ? 2 : 1);

const gamesOf = (yesOn: (day: number) => readonly string[]): AliasGameInterface[] =>
    squadsOf(range(0, 20), yesOn).map((squad, day) => Object.assign(squad, { players: playersOn(day) }));

const pair = (day: number): string[] => (playersOn(day) === 2 ? ['p1', 'p2'] : [day % 2 === 0 ? 'p1' : 'p2']);

const atChange = <T>(day: number, change: number, players: readonly [T, T]) => (day < change ? players[0] : players[1]);
const inStint = (day: number, end: number) => (day >= 45 && day < end ? 'p2' : 'p1');
const silent = new Set([43, 44, 55, 56]);
const playerAroundGap = (day: number) => (silent.has(day) ? null : inStint(day, 55));
const missed = new Set([5, 17, 30, 31, 52, 70, 71, 72]);
const irregularVoters = (day: number) => [
    ...(missed.has(day) ? [] : ['p1']),
    ...(day >= 64 && day < 78 ? ['p2'] : []),
    ...(day % 3 === 0 ? ['p3'] : [])
];
const withThird = (day: number, include: boolean) => [...pair(day), ...(include ? ['p3'] : [])];
const withPlayers = (game: SquadInterface & { readonly players?: number }, day: number, counts: ReadonlyMap<number, number>) => ({
    ...game,
    players: counts.get(day) ?? game.players ?? 1
});

describe('matching one nickname to one account', () => {
    it('links the one clear account', () => {
        expect(
            certain(
                squadsOf(range(0, 11), () => ['p1']),
                { gonzo: range(0, 10) }
            )('gonzo')
        ).toEqual([['p1', 10]]);
    });

    it('refuses too few games, too small a share or too small a margin', () => {
        expect(
            certain(
                squadsOf(range(0, 9), () => ['p1']),
                { gonzo: range(0, 9) }
            )('gonzo')
        ).toEqual([]);
        expect(
            certain(
                squadsOf(range(0, 20), day => atChange(day, 17, [['p1'], []])),
                { gonzo: range(0, 20) }
            )('gonzo')
        ).toEqual([]);
        expect(
            certain(
                squadsOf(range(0, 10), day => atChange(day, 1, [['p1'], ['p1', 'p2']])),
                { gonzo: range(0, 10) }
            )('gonzo')
        ).toEqual([]);
    });

    it('leaves two close nicknames of one account undecided', () => {
        expect(
            certain(
                squadsOf(range(0, 20), () => ['p1']),
                { gonzo: range(0, 20), gonza: range(1, 19) }
            )('gonzo')
        ).toEqual([]);
    });

    it('refuses a player who is in one of those line-ups under another name', () => {
        expect(
            certain(
                squadsOf(range(0, 10), () => ['p1']),
                { gonzo: range(0, 10) },
                new Set([testId.session('g3')])
            )('gonzo')
        ).toEqual([]);
    });

    it('judges each period after a gap of more than 180 days alone', () => {
        const days = [...range(0, 10), ...range(200, 12)];
        const link = certain(
            squadsOf(days, day => [atChange(day, 100, ['p1', 'p2'])]),
            { gonzo: days }
        );

        expect(link('gonzo')).toEqual([
            ['p1', 10],
            ['p2', 12]
        ]);
    });

    it('splits a period in which the account changes', () => {
        const link = certain(
            squadsOf(range(0, 24), day => [atChange(day, 11, ['p1', 'p2'])]),
            { gonzo: range(0, 24) }
        );

        expect(link('gonzo')).toEqual([
            ['p1', 11],
            ['p2', 13]
        ]);
    });
});

describe('a player change inside one period', () => {
    it('splits a long run of one account from a short later or earlier run of another', () => {
        const later = certain(
            squadsOf(range(0, 100), day => [atChange(day, 90, ['p1', 'p2'])]),
            { gonzo: range(0, 100) }
        );
        const earlier = certain(
            squadsOf(range(0, 100), day => [atChange(day, 10, ['p2', 'p1'])]),
            { gonzo: range(0, 100) }
        );

        expect(later('gonzo')).toEqual([
            ['p1', 90],
            ['p2', 10]
        ]);
        expect(earlier('gonzo')).toEqual([
            ['p2', 10],
            ['p1', 90]
        ]);
    });

    it('splits a change at both ends', () => {
        const link = certain(
            squadsOf(range(0, 220), day => [atChange(day, 210, [atChange(day, 10, ['p2', 'p1']), 'p3'])]),
            { gonzo: range(0, 220) }
        );

        expect(link('gonzo')).toEqual([
            ['p2', 10],
            ['p1', 200],
            ['p3', 10]
        ]);
    });
});

describe('several players in one period', () => {
    it('cuts out a stint in the middle', () => {
        expect(everyone(100, day => inStint(day, 55))('gonzo')).toEqual([
            ['p1', 45],
            ['p2', 10],
            ['p1', 45]
        ]);
    });

    it('finds three stints of ten games', () => {
        expect(everyone(30, day => `p${Math.floor(day / 10) + 1}`)('gonzo')).toEqual([
            ['p1', 10],
            ['p2', 10],
            ['p3', 10]
        ]);
    });

    it('leaves games next to a stint that nobody explains unlinked', () => {
        const link = everyone(100, playerAroundGap);

        expect(link('gonzo')).toEqual([
            ['p1', 43],
            ['p2', 10],
            ['p1', 43]
        ]);
    });

    it('does not split on missed votes, even when others vote in those games', () => {
        const link = certain(squadsOf(range(0, 100), irregularVoters), { gonzo: range(0, 100), other: range(60, 22) });

        expect(link('gonzo')).toEqual([['p1', 100]]);
    });

    it('does not split on a short stint', () => {
        expect(everyone(100, day => inStint(day, 53))('gonzo')).toEqual([['p1', 100]]);
    });

    it('keeps a period unlinked when only a part of it has a clear player', () => {
        expect(everyone(40, day => atChange(day, 20, ['p1', null]))('gonzo')).toEqual([]);
    });
});

describe('suggestions', () => {
    const squads = squadsOf(range(0, 12), day => (day === 3 ? ['p2'] : ['p1', 'p2']));

    const evidence = {
        squads,
        timelines: new Map([
            [
                testId.alias('early'),
                squadsOf(range(0, 6), day => (day === 3 ? ['p2'] : ['p1', 'p2'])).map(squad => Object.assign(squad, { players: 1 }))
            ]
        ]),
        gamesUnderOtherName: (personId: PersonIdType) =>
            new Set(
                range(0, 12)
                    .filter(day => playersByDay(day).includes(personId))
                    .map(day => testId.session(`g${day}`))
            )
    };

    it('finds a player under another nickname before their own nickname starts', () => {
        expect(
            suggestLinks(evidence, new Map([[testId.person('p1'), { first: dayOf(3), last: dayOf(11) }]])).map(
                ({ aliasId, personId, games, shared, from, to }) => [aliasId, personId, games, shared, from, to]
            )
        ).toEqual([['early', 'p1', 3, 3, dayOf(0), dayOf(2)]]);
    });

    it('suggests nobody who is already in those squads', () => {
        expect(suggestLinks(evidence, new Map())).toEqual([]);
    });
});

describe('matching a shared nickname to several accounts', () => {
    it('finds the pair that explains the squads', () => {
        const games = gamesOf(day => withThird(day, day % 5 === 0));
        const found = matchSet(games, games, () => true);

        expect(accountsOf(found)).toEqual(['p1', 'p2']);
        expect(Option.exists(found, set => isCertainSet(set))).toBe(true);
    });

    it('is not certain when another account fits as well', () => {
        const games = gamesOf(day => withThird(day, pair(day).includes('p2')));
        const found = matchSet(games, games, () => true);

        expect(Option.exists(found, set => isCertainSet(set))).toBe(false);
    });

    it('treats a single squad with more players as a slip', () => {
        const games = gamesOf(pair).map((game, day) => withPlayers(game, day, new Map([[0, 3]])));

        expect(accountsOf(matchSet(games, games, () => true))).toHaveLength(2);
    });

    it('takes the largest count that occurs in two squads', () => {
        const games = gamesOf(pair).map((game, day) =>
            withPlayers(
                game,
                day,
                new Map([
                    [0, 4],
                    [3, 3]
                ])
            )
        );

        expect(accountsOf(matchSet(games, games, () => true))).toHaveLength(2);
    });

    it('never explains a shared nickname with one person', () => {
        const games = squadsOf(range(0, 20), () => ['p1']).map((squad, day) =>
            withPlayers(
                squad,
                day,
                new Map([
                    [0, 3],
                    [1, 2]
                ])
            )
        );

        expect(Option.isNone(matchSet(games, games, () => true))).toBe(true);
    });

    it('bounds the search for large sets', () => {
        const allPlayers = range(1, 60).map(index => `p${index}`);
        const games = squadsOf(range(0, 20), () => allPlayers).map(squad => Object.assign(squad, { players: 8 }));
        const startedAt = performance.now();

        expect(accountsOf(matchSet(games, games, () => true))).toHaveLength(8);
        expect(performance.now() - startedAt).toBeLessThan(5000);
    });

    it('leaves out accounts that are in those squads under another name', () => {
        const games = gamesOf(pair);

        expect(accountsOf(matchSet(games, games, account => account !== 'p2'))).not.toContain('p2');
    });
});
