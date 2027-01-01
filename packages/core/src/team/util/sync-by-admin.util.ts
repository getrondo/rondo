import { syncRoster } from './sync-roster.util.ts';

import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

export const syncByAdmin = (
    state: typeof DraftStateSchema.Type,
    roster: readonly PersonIdType[],
    goalkeepers: readonly PersonIdType[] | null = null
): typeof DraftStateSchema.Type => {
    const synced = syncRoster(state, roster, goalkeepers);

    return synced === state ? state : { ...synced, joined: state.joined.filter(personId => roster.includes(personId)), left: state.left };
};
