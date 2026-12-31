import { spreadOf } from './spread-of.util.ts';

import type { SolverStateInterface } from '../interface/solver-state.interface.ts';

export const strengthSpread = (state: SolverStateInterface): number => {
    const { model } = state;
    const largest = Math.max(...state.sizes);

    return spreadOf(state.totals.map((total, team) => total + (largest - (state.sizes[team] ?? 0)) * model.meanStrength));
};
