import { toggle } from './toggle.util.ts';
import { withChange } from './with-change.util.ts';

import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

export const toggleKeeper = (state: typeof DraftStateSchema.Type, personId: PersonIdType): typeof DraftStateSchema.Type => ({
    ...withChange(state, { keepers: toggle(state.keepers, personId) }, state.variant),
    keeperEdits: [...new Set([...(state.keeperEdits ?? []), personId])]
});
