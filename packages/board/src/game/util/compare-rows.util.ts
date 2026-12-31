import type { TeamRowInterface } from '../interface/team-row.interface.ts';

const rankOf = (row: TeamRowInterface): readonly number[] => [row.points, row.scored - row.missed, row.scored];

export const compareRows = (left: TeamRowInterface, right: TeamRowInterface): number => {
    const rival = rankOf(right);

    return rankOf(left).reduce((order, value, index) => (order === 0 ? (rival[index] ?? 0) - value : order), 0);
};
