import { withChange } from './with-change.util.ts';

import type { DraftStateSchema } from '@rondo/contracts';

const swapped = (member: string, first: string, second: string): string => {
    if (member === first) {
        return second;
    }

    return member === second ? first : member;
};

export const swapPlayers = (state: typeof DraftStateSchema.Type, first: string, second: string): typeof DraftStateSchema.Type =>
    withChange(state, { teams: state.teams.map(team => team.map(member => swapped(member, first, second))) });
