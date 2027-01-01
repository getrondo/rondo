import { baseWeights } from '../../balance/constant/base-weights.constant.ts';
import { buildModel } from '../../balance/util/build-model.util.ts';
import { emptyState } from '../../balance/util/empty-state.util.ts';
import { place } from '../../balance/util/place.util.ts';

import type { SolverInputInterface } from '../../balance/interface/solver-input.interface.ts';
import type { SolverStateInterface } from '../../balance/interface/solver-state.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export const stateOf = (input: SolverInputInterface, teams: readonly (readonly PersonIdType[])[]): SolverStateInterface => {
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
