import type { SolverStateInterface } from '../interface/solver-state.interface.ts';

export const linkOf = (state: SolverStateInterface, player: number, team: number): number =>
    state.link[player * state.model.teamCount + team] ?? 0;
