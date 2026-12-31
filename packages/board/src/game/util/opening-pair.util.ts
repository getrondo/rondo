// The first two teams open the first pitch, the next two the second one
export const openingPair = (teams: readonly number[], field: number): readonly number[] => teams.slice((field - 1) * 2, field * 2);
