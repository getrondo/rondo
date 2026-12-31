import { hardWeight } from '../constant/hard-weight.constant.ts';

import { spreadOf } from './spread-of.util.ts';

import type { SolverStateInterface } from '../interface/solver-state.interface.ts';

export const teamCost = (state: SolverStateInterface): number => {
    const { model } = state;
    const largest = Math.max(...state.sizes);
    const adjusted = state.totals.map((total, team) => total + (largest - (state.sizes[team] ?? 0)) * model.meanStrength);
    const average = adjusted.reduce((sum, value) => sum + value, 0) / model.teamCount;
    const deviation = adjusted.reduce((sum, value) => sum + Math.abs(value - average), 0) / model.teamCount;
    const fewestGks = Math.floor(model.gkTotal / model.teamCount);
    const mostGks = Math.ceil(model.gkTotal / model.teamCount);
    const gkMisses = state.gks.reduce((sum, count) => sum + Math.max(0, fewestGks - count) + Math.max(0, count - mostGks), 0);
    let roleMisses = 0;

    for (let role = 0; role < model.roleCount; role += 1) {
        const counts = Array.from({ length: model.teamCount }, (_, team) => state.roleCounts[team * model.roleCount + role] ?? 0);
        const total = counts.reduce((sum, count) => sum + count, 0);
        roleMisses += Math.max(0, spreadOf(counts) - (total % model.teamCount === 0 ? 0 : 1));
    }

    const shortTotal = state.shorts.reduce((sum, value, team) => sum + ((state.sizes[team] ?? 0) < largest ? value : 0), 0);

    return (
        model.weights.strength * (spreadOf(adjusted) + deviation / 2) +
        model.weights.uncertainty * spreadOf(state.variances) +
        model.weights.short * shortTotal +
        model.weights.role * roleMisses +
        hardWeight * (gkMisses + Math.max(0, spreadOf(state.sizes) - 1))
    );
};
