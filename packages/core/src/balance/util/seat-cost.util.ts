import type { SolverModelInterface } from '../interface/solver-model.interface.ts';

export const seatCost = (model: SolverModelInterface, player: number, team: number): number =>
    model.seat[player * model.teamCount + team] ?? 0;
