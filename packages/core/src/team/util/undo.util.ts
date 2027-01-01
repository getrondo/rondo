import { isDefined } from '@rnw-community/shared';

import type { DraftStateSchema } from '@rondo/contracts';

export const undo = (state: typeof DraftStateSchema.Type): typeof DraftStateSchema.Type => {
    const [previous, ...rest] = state.history;

    if (!isDefined(previous)) {
        return state;
    }
    const { roster: _roster, ...snapshot } = previous;
    return { ...state, ...snapshot, history: rest, variant: -1 };
};
