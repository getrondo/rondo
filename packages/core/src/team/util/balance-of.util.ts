import { tierStep } from '../../balance/constant/tier-step.constant.ts';
import { strengthSpread } from '../../balance/util/strength-spread.util.ts';

import { stateOf } from './state-of.util.ts';

import type { SolverInputInterface } from '../../balance/interface/solver-input.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export const balanceOf = (input: SolverInputInterface, teams: readonly (readonly PersonIdType[])[]): number => {
    const state = stateOf(input, teams);

    return Math.max(0, Math.min(1, 1 - strengthSpread(state) / (2 * tierStep)));
};
