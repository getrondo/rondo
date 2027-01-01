import { isDefined } from '@rnw-community/shared';

import { playersOf } from './players-of.util.ts';
import { without } from './without.util.ts';

import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

// With the votes' goalkeepers given, keepers follow them, except players the admin set by hand
export const syncRoster = (
    state: typeof DraftStateSchema.Type,
    roster: readonly PersonIdType[],
    goalkeepers: readonly PersonIdType[] | null = null
): typeof DraftStateSchema.Type => {
    const placed = playersOf(state);
    const left = placed.filter(personId => !roster.includes(personId));
    const joined = roster.filter(personId => !placed.includes(personId));
    const edits = state.keeperEdits ?? [];
    const keepers = isDefined(goalkeepers)
        ? roster.filter(personId => (edits.includes(personId) ? state.keepers : goalkeepers).includes(personId))
        : state.keepers;
    const isSameKeepers = keepers.length === state.keepers.length && keepers.every(personId => state.keepers.includes(personId));

    if (left.length + joined.length === 0) {
        return isSameKeepers ? state : { ...state, keepers };
    }

    return {
        ...state,
        teams: without(state.teams, left),
        pending: [...state.pending.filter(personId => !left.includes(personId)), ...joined],
        locks: state.locks.filter(personId => !left.includes(personId)),
        keepers,
        joined: [...state.joined.filter(personId => !left.includes(personId)), ...joined],
        left: [...state.left.filter(personId => !joined.includes(personId)), ...left.filter(personId => !state.joined.includes(personId))],
        variant: -1
    };
};
