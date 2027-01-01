import { solveColoured } from '../../balance/util/solve-coloured.util.ts';

import { coloursOf } from './colours-of.util.ts';
import { goalkeepersOf } from './goalkeepers-of.util.ts';
import { initialState } from './initial-state.util.ts';
import { solverInputFor } from './solver-input-for.util.ts';
import { usualTeamCount } from './usual-team-count.util.ts';

import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';
import type { ActionSchema } from '@rondo/contracts';

type ProposedTeam = (typeof ActionSchema.cases.publish_teams.Type)['teams'][number];

export const solvedTeams = (inputs: TeamInputsInterface, draftColours: readonly string[], teamCount: number | null): ProposedTeam[] => {
    const keepers = goalkeepersOf(inputs);
    const count = teamCount ?? usualTeamCount(inputs.players.length, inputs.game.fieldsPlanned);
    const empty = initialState({ variants: [], reasons: [], colours: [], keepers });
    const [best] = solveColoured(solverInputFor(inputs, empty, { teamCount: count, proposals: 1 }), {
        colours: coloursOf(inputs, draftColours, count),
        affinities: inputs.affinities
    });
    const nameOf = new Map(inputs.members.map(member => [member.personId, member.displayName]));

    return (best?.teams ?? []).map((members, index): ProposedTeam => ({
        ordinal: index + 1,
        players: members.map(personId => ({ personId, displayName: nameOf.get(personId) ?? '', isGk: keepers.includes(personId) }))
    }));
};
