import { describe, expect, it } from '@effect/vitest';
import { type PersonIdType, BadgeColourEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';

import { affinitiesOf } from '../../src/balance/util/affinities-of.util.ts';
import { coloursFor } from '../../src/balance/util/colours-for.util.ts';
import { solveColoured } from '../../src/balance/util/solve-coloured.util.ts';

import type { ColouredRowInterface } from '../../src/balance/interface/coloured-row.interface.ts';
import type { SolverPlayerInterface } from '../../src/balance/interface/solver-player.interface.ts';

const game = (colours: readonly BadgeColourEnum[], index: number): ColouredRowInterface[] =>
    colours.map((colour, team) => ({
        game: testId.session(`${colours.join('')}${index}`),
        date: `2026-0${index}-01`,
        team: team + 1,
        player: testId.person(`p${team}`),
        colour
    }));

const random = (seed: number) => {
    let current = seed % 2_147_483_647;

    return () => {
        current = (current * 48_271) % 2_147_483_647;

        return current / 2_147_483_647;
    };
};

const colourOf = (id: string): BadgeColourEnum => (id.startsWith('r') ? BadgeColourEnum.RED : BadgeColourEnum.GREEN);

const rgb: readonly BadgeColourEnum[] = [BadgeColourEnum.RED, BadgeColourEnum.GREEN, BadgeColourEnum.BLUE];

const player = (id: string, strength = 25): SolverPlayerInterface => ({
    id: testId.person(id),
    strength,
    uncertainty: 5,
    isGk: false,
    roles: [],
    hostId: null,
    shortScore: 0
});

// One row per colour given, the newest first
const historyOf = (id: string, colours: readonly (BadgeColourEnum | null)[]): ColouredRowInterface[] =>
    colours.map((colour, index) => ({
        game: testId.session(`g${String(index).padStart(2, '0')}`),
        date: new Date(Date.UTC(2026, 9, 1) - index * 86_400_000).toISOString().slice(0, 10),
        team: rgb.indexOf(colour ?? BadgeColourEnum.RED) + 1,
        player: testId.person(id),
        colour
    }));

const times = (colour: BadgeColourEnum, count: number): BadgeColourEnum[] => Array.from({ length: count }, () => colour);

const half = (colour: BadgeColourEnum): BadgeColourEnum[] => [...times(colour, 5), BadgeColourEnum.WHITE, BadgeColourEnum.WHITE];

const regulars = (
    entries: readonly (readonly [string, readonly (BadgeColourEnum | null)[]])[],
    fixed = new Map<PersonIdType, BadgeColourEnum>()
) =>
    affinitiesOf(
        entries.flatMap(([id, colours]) => historyOf(id, colours)),
        new Map(
            entries.map(([name]) => {
                const id = testId.person(name);
                return [id, fixed.get(id) ?? null] as const;
            })
        )
    );

const teamOf = (teams: readonly (readonly string[])[] | undefined, id: string): number =>
    (teams ?? []).findIndex(team => team.includes(id));

const inputOf = (players: readonly SolverPlayerInterface[], teamCount: number) => ({
    players,
    teamCount,
    locks: new Map<PersonIdType, number>(),
    habits: new Map<string, number>(),
    recent: new Map<string, number>()
});

const alternatingColour = (index: number) => (index % 2 === 0 ? BadgeColourEnum.RED : BadgeColourEnum.GREEN);
const colourAt = (colours: readonly BadgeColourEnum[], index: number) => colours[index % colours.length] ?? BadgeColourEnum.RED;
const habitOf = (offset: number) => (offset % 2 === 1 ? 3 : -3);
const strengthOf = (id: string) => (id.startsWith('r') ? 31 : 25);
const even = (balance: number | undefined) => (balance ?? 0) >= 0.85;
const offsetAt = (offsets: readonly number[], entry: number) => offsets[entry % offsets.length] ?? 0;
const usualPair = (pair: string, offset: number) => ((offset + 1) % 3 === 0 ? [[pair, 2] as const] : []);

describe('home colours', () => {
    it('learns a strong colour from at least eight of the last twenty squads with a colour and 80% of them', () => {
        const affinities = regulars([
            [
                'strong',
                [
                    ...times(BadgeColourEnum.RED, 4),
                    null,
                    ...times(BadgeColourEnum.RED, 2),
                    BadgeColourEnum.GREEN,
                    BadgeColourEnum.RED,
                    ...times(BadgeColourEnum.RED, 1)
                ]
            ],
            ['seven', times(BadgeColourEnum.RED, 7)],
            ['mixed', [...times(BadgeColourEnum.RED, 7), ...times(BadgeColourEnum.GREEN, 3)]],
            ['moved', [...times(BadgeColourEnum.BLUE, 20), ...times(BadgeColourEnum.RED, 30)]],
            ['none', []]
        ]);
        const homes = [...affinities].map(([id, affinity]) => [id, affinity.home]);

        expect(homes).toEqual([
            ['strong', 'red'],
            ['seven', null],
            ['mixed', null],
            ['moved', 'blue'],
            ['none', null]
        ]);
        expect(affinities.get(testId.person('moved'))?.shares.get('red')).toBeUndefined();
        expect(affinities.get(testId.person('moved'))?.shares.get('blue')).toBeCloseTo(20 / 21);
        expect(affinities.get(testId.person('seven'))?.shares.get('red')).toBeCloseTo(7 / 8);
    });

    it('lets the colour an admin fixed win', () => {
        const fixed = regulars([['fixed', times(BadgeColourEnum.RED, 10)]], new Map([[testId.person('fixed'), BadgeColourEnum.GREEN]]));

        expect(fixed.get(testId.person('fixed'))).toEqual({ home: 'green', fixed: 'green', shares: new Map([['green', 20]]) });
    });

    it('takes the most frequent set of colours for the team count, then the most played colours', () => {
        const rows = [
            game([BadgeColourEnum.BLUE, BadgeColourEnum.WHITE], 9),
            game([BadgeColourEnum.GREEN, BadgeColourEnum.RED], 8),
            game([BadgeColourEnum.RED, BadgeColourEnum.GREEN], 7),
            game([BadgeColourEnum.BLUE, BadgeColourEnum.GREEN, BadgeColourEnum.RED], 6),
            game([BadgeColourEnum.RED, BadgeColourEnum.GREEN, BadgeColourEnum.BLUE], 5),
            game([BadgeColourEnum.GREEN, BadgeColourEnum.RED], 4)
        ].flat();

        expect(coloursFor(rows, 2)).toEqual(['red', 'green']);
        expect(coloursFor(rows, 3)).toEqual(['red', 'blue', 'green']);
        expect(coloursFor(rows, 4)).toEqual(['red', 'green', 'blue', 'white']);
        expect(coloursFor([], 2)).toEqual(['red', 'blue']);
    });

    it('gives each team the colour its players usually wear, weak habits included', () => {
        const players = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map(id => player(id));

        const affinities = regulars(players.map(({ id }, index) => [id, half(colourAt(rgb, index))]));
        // Habits tie the three of one colour together, so only the colour of each team is open
        const habits = new Map(
            players.flatMap((first, left) =>
                players.slice(left + 1).flatMap((second, offset) => usualPair(`${first.id}|${second.id}`, offset))
            )
        );

        for (const colours of [
            rgb,
            [BadgeColourEnum.BLUE, BadgeColourEnum.RED, BadgeColourEnum.GREEN] as const,
            [BadgeColourEnum.GREEN, BadgeColourEnum.BLUE, BadgeColourEnum.RED] as const
        ]) {
            const [best] = solveColoured({ ...inputOf(players, 3), habits }, { colours, affinities });
            const placed = best?.teams.map((team, index) => [
                colours[index],
                team.map(id => players.findIndex(entry => entry.id === id) % 3)
            ]);

            expect(placed?.map(([colour, kinds]) => [colour, kinds])).toEqual(
                colours.map(colour => [colour, times(BadgeColourEnum.RED, 3).map(() => rgb.indexOf(colour))])
            );
        }
    });

    it('keeps a strong regular in his colour over several occasional players', () => {
        const occasional = ['a', 'b', 'c'];
        const affinities = regulars([
            ['home', times(BadgeColourEnum.RED, 10)],
            ...occasional.map(id => [id, times(BadgeColourEnum.GREEN, 1)] as const)
        ]);
        const players = ['home', ...occasional, 'w', 'x', 'y', 'z'].map(id => player(id));
        const habits = new Map(occasional.map(id => [`${id}|home`, 20] as const));
        const [best] = solveColoured({ ...inputOf(players, 2), habits, proposals: 1 }, { colours: ['red', 'green'], affinities });

        expect(best?.teams[0]?.toSorted()).toEqual(['a', 'b', 'c', 'home']);
    });

    it('never lets learned colours make «Сили рівні» into less when an even split exists', () => {
        for (let index = 1; index <= 150; index += 1) {
            const next = random(index * 15_485_863);
            const teamCount = 2 + (index % 3);
            const colours = [...rgb, BadgeColourEnum.YELLOW].slice(0, teamCount);
            const offsets = colours.map(() => next() * 0.8);
            const players = Array.from({ length: teamCount * (4 + (index % 6)) }, (_, entry) =>
                player(`p${String(entry).padStart(2, '0')}`, 25 + offsetAt(offsets, entry) + (next() - 0.5) * 0.4 * (index % 5))
            );
            const affinities = regulars(players.map(({ id }, entry) => [id, times(colourAt(colours, entry), 10)]));
            const input = { ...inputOf(players, teamCount), proposals: 1 };
            const [plain] = solveColoured(input, { colours, affinities: new Map() });
            const [coloured] = solveColoured(input, { colours, affinities });

            expect({ index, even: even(coloured?.balance) }).toEqual({ index, even: even(plain?.balance) });
        }
    });

    it('gives colours to five and six teams within a second', () => {
        const all: readonly BadgeColourEnum[] = [
            BadgeColourEnum.RED,
            BadgeColourEnum.BLUE,
            BadgeColourEnum.GREEN,
            BadgeColourEnum.YELLOW,
            BadgeColourEnum.WHITE,
            BadgeColourEnum.ORANGE
        ];
        const players = Array.from({ length: 36 }, (_, index) => player(`p${String(index).padStart(2, '0')}`));
        const affinities = regulars(players.map(({ id }, index) => [id, times(colourAt(all, index), 6)]));
        const started = performance.now();
        const [five] = solveColoured({ ...inputOf(players, 5), proposals: 1 }, { colours: all.slice(0, 5), affinities });
        const [six] = solveColoured({ ...inputOf(players, 6), proposals: 1 }, { colours: all, affinities });

        expect(five?.teams.flat()).toHaveLength(36);
        expect(six?.teams.flat()).toHaveLength(36);
        expect(performance.now() - started).toBeLessThan(1000);
    });

    it('keeps strong players apart in their own colours and together in one, but never against the levels', () => {
        const homes = ['r1', 'r2', 'r3', 'g1', 'g2', 'g3'];

        const others = Array.from({ length: 8 }, (_, index) => `x${index}`);
        const affinities = regulars([...homes.map(id => [id, times(colourOf(id), 10)] as const), ...others.map(id => [id, []] as const)]);
        const level = [...homes, ...others].map(id => player(id));
        const colours = ['red', 'green'] as const;
        const [easy] = solveColoured(inputOf(level, 2), { colours, affinities });
        const strongReds = [...homes, ...others].map(id => player(id, strengthOf(id)));
        const [levelled] = solveColoured(inputOf(strongReds, 2), { colours, affinities });
        const reds = levelled?.teams.map(team => team.filter(id => id.startsWith('r')).length);

        expect(homes.map(id => teamOf(easy?.teams, id))).toEqual([0, 0, 0, 1, 1, 1]);
        expect(reds?.toSorted()).toEqual([1, 2]);
    });

    it('places a newcomer into his colour without moving the others and follows no colour against a lock', () => {
        const players = Array.from({ length: 12 }, (_, index) => player(`m${String(index).padStart(2, '0')}`));
        const anchor = [players.slice(0, 6), players.slice(6)].map(team => team.map(entry => entry.id));
        const affinities = regulars([['late', times(BadgeColourEnum.GREEN, 10)]]);
        const place = (colours: readonly BadgeColourEnum[], locks = new Map<PersonIdType, number>()) =>
            solveColoured({ ...inputOf([...players, player('late')], 2), anchor, locks }, { colours, affinities })[0];

        expect(teamOf(place([BadgeColourEnum.RED, BadgeColourEnum.GREEN])?.teams, 'late')).toBe(1);
        expect(teamOf(place([BadgeColourEnum.GREEN, BadgeColourEnum.RED])?.teams, 'late')).toBe(0);
        expect(place([BadgeColourEnum.RED, BadgeColourEnum.GREEN])?.moves).toBe(0);
        expect(teamOf(place([BadgeColourEnum.RED, BadgeColourEnum.GREEN], new Map([[testId.person('late'), 0]]))?.teams, 'late')).toBe(0);
    });

    it('follows the colour an admin fixed against every habit of playing together', () => {
        const ids = Array.from({ length: 12 }, (_, index) => `p${String(index).padStart(2, '0')}`);
        const levels = [...ids.map(id => player(id)).slice(0, 11), player('p11', 25.1)];
        const affinities = regulars(
            ids.map((id, index) => [id, times(alternatingColour(index), 10)]),
            new Map([[testId.person('p00'), BadgeColourEnum.GREEN]])
        );
        const habits = new Map(
            ids.flatMap((first, left) => ids.slice(left + 1).map((second, offset) => [`${first}|${second}`, habitOf(offset)] as const))
        );

        for (const players of [ids.map(id => player(id)), levels]) {
            const proposals = solveColoured({ ...inputOf(players, 2), habits }, { colours: ['red', 'green'], affinities });

            expect(teamOf(proposals.find(({ reason }) => Object.is(reason, 'usual'))?.teams, 'p00')).toBe(1);
        }
    });

    it('never moves locked players to another team for the colours and answers the same in any order', () => {
        const players = Array.from({ length: 12 }, (_, index) => player(`p${String(index).padStart(2, '0')}`, 20 + (index % 4)));
        const affinities = regulars(players.map(({ id }, index) => [id, times(alternatingColour(index), 10)]));
        const locks = new Map(players.slice(0, 8).map(({ id }, index) => [id, 1 - (index % 2)]));
        const context = { colours: ['red', 'green'] as const, affinities };
        const proposals = solveColoured({ ...inputOf(players, 2), locks }, context);
        const anchor = [1, 0].map(team => players.filter((_player, index) => index % 2 === team).map(({ id }) => id));
        const level = players.map(({ id }) => player(id));
        const [anchored] = solveColoured({ ...inputOf(level, 2), anchor }, context);
        const free = solveColoured(inputOf(players, 2), context);
        const reversed = solveColoured(inputOf(players.toReversed(), 2), context);
        const sets = (result: typeof free) => result.map(proposal => proposal.teams.map(team => team.toSorted()));

        expect(proposals.map(({ teams }) => [...locks.keys()].map(id => teamOf(teams, id)))).toEqual(
            Array.from({ length: 3 }, () => [...locks.values()])
        );
        expect(anchored?.teams.map(team => team.toSorted())).toEqual(anchor);
        expect(sets(reversed)).toEqual(sets(free));
    });
});
