import type { PairType } from '../type/pair.type.ts';

// Team numbers start at one. Zero is a draw, with or without a score
export const winnerOfMatch = (
    match: { readonly teams: PairType } & ({ readonly score: PairType } | { readonly score: null; readonly winner: number })
): number => {
    if ('winner' in match) {
        return match.winner;
    }

    const [left, right] = match.score;
    if (left === right) {
        return 0;
    }
    return match.teams[left > right ? 0 : 1];
};
