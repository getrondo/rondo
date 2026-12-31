import { addPlayer } from './add-player.util.ts';

import type { SolverStateInterface } from '../interface/solver-state.interface.ts';

export const place = (state: SolverStateInterface, player: number, to: number): void => {
    const { model } = state;
    const from = state.team[player] ?? -1;

    if (from >= 0) {
        addPlayer(state, player, [from, -1]);
    }

    addPlayer(state, player, [to, 1]);

    state.team[player] = to;

    for (let other = 0; other < model.size; other += 1) {
        const weight = other === player ? 0 : (model.pair[other * model.size + player] ?? 0);

        if (from >= 0) {
            state.link[other * model.teamCount + from] = (state.link[other * model.teamCount + from] ?? 0) - weight;
        }

        state.link[other * model.teamCount + to] = (state.link[other * model.teamCount + to] ?? 0) + weight;
    }
};
