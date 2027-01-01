import { withChange } from './with-change.util.ts';
import { without } from './without.util.ts';

import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

export const movePlayers = (
    state: typeof DraftStateSchema.Type,
    personIds: readonly PersonIdType[],
    team: number
): typeof DraftStateSchema.Type => {
    const teams = without(state.teams, personIds);

    return withChange(state, {
        teams: teams.map((members, index) => (index === team ? [members, personIds].flat() : members)),
        pending: state.pending.filter(member => !personIds.includes(member))
    });
};
