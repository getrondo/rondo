import { isDefined } from '@rnw-community/shared';

import { moveDelta } from '../../balance/util/move-delta.util.ts';

import { stateOf } from './state-of.util.ts';

import type { SolverInputInterface } from '../../balance/interface/solver-input.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export const bestReturn = (
    input: SolverInputInterface,
    teams: readonly (readonly PersonIdType[])[]
): { readonly personId: PersonIdType; readonly team: number } | null => {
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
