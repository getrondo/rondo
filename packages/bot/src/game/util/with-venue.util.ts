import { isDefined } from '@rnw-community/shared';
import { sizeOfPlace } from '@rondo/core';

import { advance } from './advance.util.ts';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftViewType } from '../type/draft-view.type.ts';
import type { VenueIdType, DraftSchema } from '@rondo/contracts';

export const withVenue = ({
    draft,
    venueId,
    data,
    view
}: {
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly venueId: VenueIdType;
    readonly data: NewGameDataInterface;
    readonly view: DraftViewType | null;
}): typeof DraftSchema.cases.new.Type => {
    const size = sizeOfPlace(data.history, venueId);
    const fields = size.fields ?? draft.fields;
    const resized = draft.manual || draft.custom ? {} : { fields, places: size.places ?? draft.places, minimum: null };
    const next = { ...draft, venueId, ...resized };

    return isDefined(view) ? { ...next, view, notice: null, summary: null } : advance(next);
};
