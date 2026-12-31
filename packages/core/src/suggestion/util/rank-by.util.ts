import { isDefined } from '@rnw-community/shared';

import { latestFirst } from './latest-first.util.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';

const decayPerWeek = 0.8;

const daysBetween = (from: string, to: string): number =>
    Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

export const rankBy = <Key>(games: readonly PastGameInterface[], today: string, keyOf: (game: PastGameInterface) => Key | null): Key[] => {
    const tally = new Map<Key, { readonly score: number; readonly last: string }>();

    for (const game of latestFirst(games)) {
        const key = keyOf(game);

        if (isDefined(key)) {
            const weight = decayPerWeek ** Math.max(0, Math.floor(daysBetween(game.localDate, today) / 7));
            const entry = tally.get(key);
            tally.set(key, { score: (entry?.score ?? 0) + weight, last: entry?.last ?? game.localDate });
        }
    }

    return [...tally.entries()]
        .toSorted(([, left], [, right]) => right.score - left.score || right.last.localeCompare(left.last))
        .map(([key]) => key);
};
