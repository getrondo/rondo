import { isDefined } from '@rnw-community/shared';

import { coloursOf } from './colours-of.util.ts';
import { goalkeepersOf } from './goalkeepers-of.util.ts';
import { initialState } from './initial-state.util.ts';
import { solve } from './solve.util.ts';
import { usualTeamCount } from './usual-team-count.util.ts';
import { withChange } from './with-change.util.ts';

import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';
import type { DraftStateSchema } from '@rondo/contracts';

export const freshState = (
    inputs: TeamInputsInterface,
    teamCount: number = usualTeamCount(inputs.players.length, inputs.game.fieldsPlanned),
    base: typeof DraftStateSchema.Type | null = null
): typeof DraftStateSchema.Type => {
    const keepers = base?.keepers ?? goalkeepersOf(inputs);
    const colours = coloursOf(inputs, base?.colours ?? [], teamCount);
    const start = base ?? initialState({ variants: [], reasons: [], colours, keepers });
    const proposals = solve(inputs, { ...start, colours }, { teamCount });
    const variants = proposals.map(proposal => proposal.teams);
    const reasons = proposals.map(proposal => proposal.reason);

    if (!isDefined(base)) {
        return initialState({ variants, reasons, colours, keepers });
    }

    return { ...withChange(base, { teams: variants[0] ?? base.teams, colours, pending: [] }, 0), variants, reasons };
};
