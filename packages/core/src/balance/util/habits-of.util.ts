import { isDefined } from '@rnw-community/shared';

import { pairKey } from './pair-key.util.ts';

import type { HabitsInterface } from '../interface/habits.interface.ts';
import type { LineupRowInterface } from '../interface/lineup-row.interface.ts';
import type { SessionIdType, PersonIdType } from '@rondo/contracts';

const halfLifeDays = 120;
const smoothing = 1;
const recentWeights = [1, 0.5, 0.25];
const dayMs = 86_400_000;

interface PairTally {
    weight: number;
    observed: number;
    expected: number;
}

const gamesOf = (rows: readonly LineupRowInterface[]): LineupRowInterface[][] => {
    const byGame = new Map<SessionIdType, LineupRowInterface[]>();

    for (const row of rows) {
        byGame.set(row.game, [...(byGame.get(row.game) ?? []), row]);
    }

    return [...byGame.values()].toSorted((left, right) => (right[0]?.date ?? '').localeCompare(left[0]?.date ?? ''));
};

const recentPairs = (games: readonly LineupRowInterface[][], among: ReadonlySet<PersonIdType> | null): Map<string, number> => {
    const recent = new Map<string, number>();

    for (const [index, game] of games.slice(0, recentWeights.length).entries()) {
        const players = game.filter(row => !isDefined(among) || among.has(row.player));

        for (const [position, first] of players.entries()) {
            for (const second of players.slice(position + 1).filter(row => row.team === first.team)) {
                const key = pairKey(first.player, second.player);
                recent.set(key, (recent.get(key) ?? 0) + (recentWeights[index] ?? 0));
            }
        }
    }

    return recent;
};

const shortPlayers = (games: readonly LineupRowInterface[][], among: ReadonlySet<PersonIdType> | null): Map<PersonIdType, number> => {
    const short = new Map<PersonIdType, number>();

    for (const [index, game] of games.slice(0, recentWeights.length).entries()) {
        const sizes = new Map<number, number>();

        for (const row of game) {
            sizes.set(row.team, (sizes.get(row.team) ?? 0) + 1);
        }

        const largest = Math.max(...sizes.values());

        for (const row of game.filter(entry => (sizes.get(entry.team) ?? 0) < largest && (!isDefined(among) || among.has(entry.player)))) {
            short.set(row.player, (short.get(row.player) ?? 0) + (recentWeights[index] ?? 0));
        }
    }

    return short;
};

export const habitsOf = (
    rows: readonly LineupRowInterface[],
    today: string,
    among: ReadonlySet<PersonIdType> | null = null
): HabitsInterface => {
    const now = Date.parse(today);
    const games = gamesOf(rows.filter(row => row.date < today && row.team > 0));
    const tallies = new Map<string, PairTally>();
    const tallyGame = (game: readonly LineupRowInterface[], weight: number): void => {
        const sizes = new Map<number, number>();

        for (const row of game) {
            sizes.set(row.team, (sizes.get(row.team) ?? 0) + 1);
        }

        const others = game.length - 1;
        const players = game.filter(row => !isDefined(among) || among.has(row.player));

        for (const [index, first] of players.entries()) {
            for (const second of players.slice(index + 1)) {
                const key = pairKey(first.player, second.player);
                const chance = ((sizes.get(first.team) ?? 1) - 1 + (sizes.get(second.team) ?? 1) - 1) / 2 / Math.max(1, others);
                const tally = tallies.get(key) ?? { weight: 0, observed: 0, expected: 0 };
                tally.weight += weight;
                tally.observed += first.team === second.team ? weight : 0;
                tally.expected += weight * chance;
                tallies.set(key, tally);
            }
        }
    };

    for (const game of games) {
        const age = Math.max(0, (now - Date.parse(game[0]?.date ?? today)) / dayMs);
        tallyGame(game, 0.5 ** (age / halfLifeDays));
    }

    const habits = new Map(
        [...tallies].map(([key, { weight, observed, expected }]): [string, number] => [
            key,
            Math.log((observed + smoothing) / (weight - observed + smoothing)) -
                Math.log((expected + smoothing) / (weight - expected + smoothing))
        ])
    );

    return { habits, recent: recentPairs(games, among), short: shortPlayers(games, among) };
};
