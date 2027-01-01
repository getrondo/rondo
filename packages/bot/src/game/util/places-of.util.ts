import { sizeAt } from '@rondo/core';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema } from '@rondo/contracts';

export const placesOf = (draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface): number =>
    draft.places ?? sizeAt(data.history, draft.venueId, draft.localDate ?? data.today).places ?? 15 * (draft.fields ?? 1);
