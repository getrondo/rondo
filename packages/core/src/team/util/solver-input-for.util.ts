import { isNotEmptyArray } from '@rnw-community/shared';

import { playersOf } from './players-of.util.ts';
import { teamIndexOf } from './team-index-of.util.ts';

import type { SolverInputInterface } from '../../balance/interface/solver-input.interface.ts';
import type { SolverPlayerInterface } from '../../balance/interface/solver-player.interface.ts';
import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';
import type { DraftStateSchema } from '@rondo/contracts';

export const solverInputFor = (
    inputs: TeamInputsInterface,
    state: typeof DraftStateSchema.Type,
    extra: Partial<SolverInputInterface> = {}
): SolverInputInterface => {
    const placed = new Set(playersOf(state));

    return {
        players: inputs.players
            .filter(player => placed.has(player.id) || !isNotEmptyArray(state.teams))
            .map((player): SolverPlayerInterface => ({
                id: player.id,
                strength: player.strength,
                uncertainty: player.uncertainty,
                isGk: state.keepers.includes(player.id),
                roles: player.roles,
                hostId: player.hostId,
                shortScore: player.shortScore
            })),
        teamCount: Math.max(2, state.teams.length),
        locks: new Map(state.locks.map(personId => [personId, teamIndexOf(state, personId)])),
        habits: inputs.habits,
        recent: inputs.recent,
        ...extra
    };
};
