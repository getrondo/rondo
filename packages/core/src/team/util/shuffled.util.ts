import { isDefined } from '@rnw-community/shared';

import { solve } from './solve.util.ts';
import { withChange } from './with-change.util.ts';

import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';
import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

export const shuffled = (inputs: TeamInputsInterface, state: typeof DraftStateSchema.Type): typeof DraftStateSchema.Type => {
    const current = new Set(state.teams.map(members => members.toSorted().join(',')));
    const proposals = solve(inputs, state);
    const differing = (teams: readonly (readonly PersonIdType[])[]) =>
        teams.filter(members => !current.has(members.toSorted().join(','))).length;
    const [best] = proposals.toSorted((left, right) => differing(right.teams) - differing(left.teams));

    return isDefined(best) ? withChange(state, { teams: best.teams, pending: [] }) : state;
};
