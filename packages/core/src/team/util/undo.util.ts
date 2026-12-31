import { isDefined } from '@rnw-community/shared';

import type { DraftStateSchema } from '@rondo/contracts';

export const undo = (state: typeof DraftStateSchema.Type): typeof DraftStateSchema.Type => {
    const [previous, ...rest] = state.history;

    return isDefined(previous) ? { ...state, ...previous, history: rest, variant: -1 } : state;
};
