import { seatCost } from './seat-cost.util.ts';
import { teamCost } from './team-cost.util.ts';

import type { SolverStateInterface } from '../interface/solver-state.interface.ts';

export const totalCost = (state: SolverStateInterface): number => {
    const { model } = state;
    let pairs = 0;

    for (let player = 0; player < model.size; player += 1) {
        pairs += state.link[player * state.model.teamCount + (state.team[player] ?? 0)] ?? 0;
        pairs += 2 * seatCost(model, player, state.team[player] ?? 0);
    }

    return teamCost(state) + pairs / 2;
};
