import { addPlayer } from './add-player.util.ts';

import type { SolverStateInterface } from '../interface/solver-state.interface.ts';

export const shiftAggregates = (state: SolverStateInterface, player: number, route: readonly [number, number]): void => {
    addPlayer(state, player, [route[0], -1]);
    addPlayer(state, player, [route[1], 1]);
};
