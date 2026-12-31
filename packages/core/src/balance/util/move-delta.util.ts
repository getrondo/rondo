import { linkOf } from './link-of.util.ts';
import { seatCost } from './seat-cost.util.ts';
import { shiftAggregates } from './shift-aggregates.util.ts';
import { teamCost } from './team-cost.util.ts';

import type { SolverStateInterface } from '../interface/solver-state.interface.ts';

export const moveDelta = (state: SolverStateInterface, player: number, to: number): number => {
    const { model } = state;
    const from = state.team[player] ?? 0;
    const before = teamCost(state);
    shiftAggregates(state, player, [from, to]);
    const after = teamCost(state);
    shiftAggregates(state, player, [to, from]);

    return (
        after -
        before +
        linkOf(state, player, to) -
        linkOf(state, player, from) +
        seatCost(model, player, to) -
        seatCost(model, player, from)
    );
};
