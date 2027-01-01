import { toggle } from './toggle.util.ts';
import { withChange } from './with-change.util.ts';

import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

export const toggleLock = (state: typeof DraftStateSchema.Type, personId: PersonIdType): typeof DraftStateSchema.Type =>
    withChange(state, { locks: toggle(state.locks, personId) }, state.variant);
