import { withChange } from './with-change.util.ts';

import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

const swapped = (member: PersonIdType, first: PersonIdType, second: PersonIdType): PersonIdType => {
    if (member === first) {
        return second;
    }

    return member === second ? first : member;
};

export const swapPlayers = (state: typeof DraftStateSchema.Type, first: PersonIdType, second: PersonIdType): typeof DraftStateSchema.Type =>
    withChange(state, { teams: state.teams.map(team => team.map(member => swapped(member, first, second))) });
