import type { SolverStateInterface } from '../interface/solver-state.interface.ts';

const addTo = (values: number[], index: number, amount: number): void => {
    values[index] = (values[index] ?? 0) + amount;
};

export const addPlayer = (state: SolverStateInterface, player: number, change: readonly [number, number]): void => {
    const { model } = state;
    const [team, sign] = change;
    addTo(state.sizes, team, sign);
    addTo(state.totals, team, sign * (model.strength[player] ?? 0));
    addTo(state.variances, team, sign * (model.variance[player] ?? 0));
    addTo(state.shorts, team, sign * (model.shortScore[player] ?? 0));
    addTo(state.gks, team, model.isGk[player] === true ? sign : 0);

    for (const role of model.roles[player] ?? []) {
        addTo(state.roleCounts, team * model.roleCount + role, sign);
    }
};
