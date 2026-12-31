import { isDefined } from '@rnw-community/shared';

import { solve } from './solve.util.ts';
import { withChange } from './with-change.util.ts';

import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';
import type { DraftStateSchema } from '@rondo/contracts';

export const rebalanced = (inputs: TeamInputsInterface, state: typeof DraftStateSchema.Type): typeof DraftStateSchema.Type => {
    const [best] = solve(inputs, state, { anchor: state.teams, proposals: 1 });

    return isDefined(best) ? withChange(state, { teams: best.teams, pending: [] }) : state;
};
