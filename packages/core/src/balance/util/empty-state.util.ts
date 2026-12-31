import type { SolverModelInterface } from '../interface/solver-model.interface.ts';
import type { SolverStateInterface } from '../interface/solver-state.interface.ts';

export const emptyState = (model: SolverModelInterface): SolverStateInterface => ({
    model,
    team: Array.from({ length: model.size }, () => -1),
    sizes: Array.from({ length: model.teamCount }, () => 0),
    totals: Array.from({ length: model.teamCount }, () => 0),
    variances: Array.from({ length: model.teamCount }, () => 0),
    shorts: Array.from({ length: model.teamCount }, () => 0),
    gks: Array.from({ length: model.teamCount }, () => 0),
    roleCounts: Array.from({ length: model.teamCount * model.roleCount }, () => 0),
    link: new Float64Array(model.size * model.teamCount)
});
