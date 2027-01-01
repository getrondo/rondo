import type { TeamRowInterface } from '../interface/team-row.interface.ts';

export const compareRows = (left: TeamRowInterface, right: TeamRowInterface): number => {
    const points = right.points - left.points;
    if (points !== 0 || !left.hasAllScores || !right.hasAllScores) {
        return points;
    }
    const difference = right.scored - right.missed - (left.scored - left.missed);

    return difference || right.scored - left.scored;
};
