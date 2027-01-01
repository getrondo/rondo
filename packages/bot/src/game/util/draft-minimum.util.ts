import { minimumOf, minimumAt } from '@rondo/core';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema } from '@rondo/contracts';

export const draftMinimum = (draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface) =>
    minimumOf(draft.minimum ?? minimumAt(data.history, draft.venueId), draft.places, draft.fields);
