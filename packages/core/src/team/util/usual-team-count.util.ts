const playersPerTeam = 6.5;

export const usualTeamCount = (players: number, fields: number | null): number =>
    Math.max(fields === 2 && players >= 20 ? 4 : 2, Math.min(6, Math.round(players / playersPerTeam)));
