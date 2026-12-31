import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { emptyState } from './empty-state.util.ts';
import { place } from './place.util.ts';
import { totalCost } from './total-cost.util.ts';

import type { SolverModelInterface } from '../interface/solver-model.interface.ts';
import type { SolverStateInterface } from '../interface/solver-state.interface.ts';
import type { HardRuleType } from '../type/hard-rule.type.ts';

const maxAssignments = 4096;

const countsOf = (model: SolverModelInterface, team: readonly number[], isCounted: (player: number) => boolean): number[] =>
    Array.from({ length: model.teamCount }, (_entry, index) => team.filter((value, player) => value === index && isCounted(player)).length);

const brokenRules = (model: SolverModelInterface, team: readonly number[]): HardRuleType[] => {
    const sizes = countsOf(model, team, () => true);
    const keepers = countsOf(model, team, player => model.isGk[player] === true);
    const fewest = Math.floor(model.gkTotal / model.teamCount);
    const most = Math.ceil(model.gkTotal / model.teamCount);
    const isUneven = Math.max(...sizes) - Math.min(...sizes) > 1;
    const isKeeperMiss = keepers.some(count => count < fewest || count > most);

    return [...(isUneven ? ['sizes' as const] : []), ...(isKeeperMiss ? ['keepers' as const] : [])];
};

const evenSizes = (model: SolverModelInterface, team: number[]): void => {
    for (let step = 0; step < model.size; step += 1) {
        const sizes = countsOf(model, team, () => true);
        const largest = sizes.indexOf(Math.max(...sizes));
        const smallest = sizes.indexOf(Math.min(...sizes));
        const mover = team.findIndex(
            (value, player) => value === largest && !isDefined(model.locked[player]) && model.isGk[player] !== true
        );

        if ((sizes[largest] ?? 0) - (sizes[smallest] ?? 0) <= 1 || mover === -1) {
            return;
        }

        team[mover] = smallest;
    }
};

const stateOf = (model: SolverModelInterface, team: readonly number[]): SolverStateInterface => {
    const state = emptyState(model);

    for (const [player, value] of team.entries()) {
        place(state, player, value);
    }

    return state;
};

const candidateOf = (state: SolverStateInterface, keepers: readonly number[], code: number): number[] => {
    const { model, team } = state;
    const next = [...team];
    let rest = code;

    for (const keeper of keepers) {
        next[keeper] = rest % model.teamCount;
        rest = Math.floor(rest / model.teamCount);
    }

    evenSizes(model, next);

    return next;
};

export const repairState = (state: SolverStateInterface): { readonly state: SolverStateInterface; readonly unresolved: HardRuleType[] } => {
    const { model } = state;
    if (isEmptyArray(brokenRules(model, state.team))) {
        return { state, unresolved: [] };
    }

    const keepers = model.isGk.flatMap((isGk, player) => (isGk && !isDefined(model.locked[player]) ? [player] : []));
    const assignments = model.teamCount ** keepers.length;
    let best = candidateOf(state, [], 0);
    let bestCost = brokenRules(model, best).length * Number.MAX_SAFE_INTEGER;

    for (let code = 0; code < (assignments <= maxAssignments ? assignments : 0); code += 1) {
        const candidate = candidateOf(state, keepers, code);
        const misses = brokenRules(model, candidate).length;
        const cost = misses > 0 ? misses * Number.MAX_SAFE_INTEGER : totalCost(stateOf(model, candidate));

        if (cost < bestCost) {
            best = candidate;
            bestCost = cost;
        }
    }

    return { state: stateOf(model, best), unresolved: brokenRules(model, best) };
};
