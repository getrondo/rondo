import { type TeamInputsInterface, teamIndexOf } from '@rondo/core';

import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

export const hostGuestsInTeam = (
    state: typeof DraftStateSchema.Type,
    inputs: TeamInputsInterface,
    hostId: PersonIdType
): PersonIdType[] => {
    const team = teamIndexOf(state, hostId);

    return inputs.members
        .filter(member => member.isGuest && member.hostId === hostId && teamIndexOf(state, member.personId) === team)
        .map(member => member.personId);
};
