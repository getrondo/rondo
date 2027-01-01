import { isDefined } from '@rnw-community/shared';

import { advance } from './advance.util.ts';

import type { DraftViewType } from '../type/draft-view.type.ts';
import type { VenueIdType, DraftSchema } from '@rondo/contracts';

export const withVenue = ({
    draft,
    venueId,
    view
}: {
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly venueId: VenueIdType;
    readonly view: DraftViewType | null;
}): typeof DraftSchema.cases.new.Type => {
    const { settings, ...kept } = draft;
    const next = { ...kept, venueId, sized: draft.custom, ...(draft.chosenRules === true ? { settings } : {}) };

    return isDefined(view) ? { ...next, view, notice: null, summary: null } : advance(next);
};
