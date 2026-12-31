import { isDefined } from '@rnw-community/shared';

import { baseWeights } from '../balance/constant/base-weights.constant.ts';
import { tierStep } from '../balance/constant/tier-step.constant.ts';
import { buildModel } from '../balance/util/build-model.util.ts';
import { emptyState } from '../balance/util/empty-state.util.ts';
import { moveDelta } from '../balance/util/move-delta.util.ts';
import { place } from '../balance/util/place.util.ts';
import { strengthSpread } from '../balance/util/strength-spread.util.ts';

import type { SolverInputInterface } from '../balance/interface/solver-input.interface.ts';
import type { SolverStateInterface } from '../balance/interface/solver-state.interface.ts';

const stateOf = (input: SolverInputInterface, teams: readonly (readonly string[])[]): SolverStateInterface => {
    const model = buildModel({ ...input, teamCount: teams.length }, baseWeights, []);
    const state = emptyState(model);

    for (const [team, members] of teams.entries()) {
        for (const member of members) {
            const player = model.ids.indexOf(member);

            if (player !== -1) {
                place(state, player, team);
            }
        }
    }

    return state;
};

export const balanceOf = (input: SolverInputInterface, teams: readonly (readonly string[])[]): number => {
    const state = stateOf(input, teams);

    return Math.max(0, Math.min(1, 1 - strengthSpread(state) / (2 * tierStep)));
};

export const bestReturn = (
    input: SolverInputInterface,
    teams: readonly (readonly string[])[]
): { readonly personId: string; readonly team: number } | null => {
    const sizes = teams.map(members => members.length);
    const largest = sizes.indexOf(Math.max(...sizes));
    const smallest = sizes.indexOf(Math.min(...sizes));

    if ((sizes[largest] ?? 0) - (sizes[smallest] ?? 0) < 2) {
        return null;
    }

    const state = stateOf(input, teams);
    const { model } = state;
    const candidates = model.ids
        .map((id, player) => ({ id, player }))
        .filter(({ player }) => state.team[player] === largest && !isDefined(model.locked[player]))
        .map(({ id, player }) => ({ id, delta: moveDelta(state, player, smallest) }))
        .toSorted((left, right) => left.delta - right.delta);

    return isDefined(candidates[0]) ? { personId: candidates[0].id, team: smallest } : null;
};
