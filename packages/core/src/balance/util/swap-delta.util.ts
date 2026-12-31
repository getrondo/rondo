import { linkOf } from './link-of.util.ts';
import { seatCost } from './seat-cost.util.ts';
import { shiftAggregates } from './shift-aggregates.util.ts';
import { teamCost } from './team-cost.util.ts';

import type { SolverStateInterface } from '../interface/solver-state.interface.ts';

export const swapDelta = (state: SolverStateInterface, first: number, second: number): number => {
    const { model } = state;
    const left = state.team[first] ?? 0;
    const right = state.team[second] ?? 0;
    const before = teamCost(state);
    shiftAggregates(state, first, [left, right]);
    shiftAggregates(state, second, [right, left]);
    const after = teamCost(state);
    shiftAggregates(state, second, [left, right]);
    shiftAggregates(state, first, [right, left]);
    const between = model.pair[first * model.size + second] ?? 0;

    return (
        after -
        before +
        linkOf(state, first, right) -
        linkOf(state, first, left) +
        linkOf(state, second, left) -
        linkOf(state, second, right) -
        2 * between +
        seatCost(model, first, right) -
        seatCost(model, first, left) +
        seatCost(model, second, left) -
        seatCost(model, second, right)
    );
};
