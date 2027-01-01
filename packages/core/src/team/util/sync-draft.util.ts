import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { freshState } from './fresh-state.util.ts';
import { goalkeepersOf } from './goalkeepers-of.util.ts';
import { rebalanced } from './rebalanced.util.ts';
import { syncRoster } from './sync-roster.util.ts';
import { usualTeamCount } from './usual-team-count.util.ts';

import type { DraftRowInterface } from '../interface/draft-row.interface.ts';
import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';

export const syncDraft = (inputs: TeamInputsInterface, { state, publishedAt }: DraftRowInterface, mode: 'open' | 'proposal') => {
    // A lineup seeded from a posted squad has no automatic variants, even before the first edit
    const automatic =
        !isDefined(publishedAt) && !isDefined(state.lastTap) && isEmptyArray(state.history) && isNotEmptyArray(state.variants);
    const count = usualTeamCount(inputs.players.length, inputs.game.fieldsPlanned);
    if (automatic && (mode === 'proposal' || state.teams.length !== count)) {
        return freshState(inputs, count);
    }
    const synced = syncRoster(
        state,
        inputs.members.map(member => member.personId),
        goalkeepersOf(inputs)
    );
    return mode === 'proposal' && isNotEmptyArray(synced.pending) ? { ...rebalanced(inputs, synced), joined: [], left: [] } : synced;
};
