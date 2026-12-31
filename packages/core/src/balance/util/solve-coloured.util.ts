import { isDefined } from '@rnw-community/shared';

import { arranged } from './arranged.util.ts';
import { solveTeams } from './solve-teams.util.ts';

import type { ColourContextInterface } from '../interface/colour-context.interface.ts';
import type { ProposalInterface } from '../interface/proposal.interface.ts';
import type { SolverInputInterface } from '../interface/solver-input.interface.ts';

// Teams come in the order of the colours: the first one wears the first colour
export const solveColoured = (input: Omit<SolverInputInterface, 'homes'>, context: ColourContextInterface): ProposalInterface[] => {
    const homes = new Map(
        [...context.affinities].flatMap(([id, { home, fixed }]) => {
            const team = isDefined(home) ? context.colours.indexOf(home) : -1;

            return team >= 0 && team < input.teamCount ? [[id, { team, isFixed: isDefined(fixed) }] as const] : [];
        })
    );
    const isOpen = !isDefined(input.anchor) && input.locks.size === 0;

    const proposals = solveTeams({ ...input, homes });

    return isOpen ? proposals.map(proposal => Object.assign(proposal, { teams: arranged(proposal.teams, context) })) : proposals;
};
