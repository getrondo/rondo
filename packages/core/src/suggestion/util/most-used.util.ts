import { isDefined } from '@rnw-community/shared';

import type { PastGameInterface } from '../interface/past-game.interface.ts';

const placeMemory = 12;

export const mostUsed = (games: readonly PastGameInterface[], valueOf: (game: PastGameInterface) => number | null): number[] => {
    const values = games
        .slice(0, placeMemory)
        .map(game => valueOf(game))
        .filter(value => isDefined(value));
    const counts = new Map<number, number>();

    for (const value of values) {
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }

    return [...counts.keys()].toSorted(
        (left, right) => (counts.get(right) ?? 0) - (counts.get(left) ?? 0) || values.indexOf(left) - values.indexOf(right)
    );
};
