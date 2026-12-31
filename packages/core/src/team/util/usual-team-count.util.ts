const playersPerTeam = 6.5;

export const usualTeamCount = (players: number): number => Math.max(2, Math.min(6, Math.round(players / playersPerTeam)));
