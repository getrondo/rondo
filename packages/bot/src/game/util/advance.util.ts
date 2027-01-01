import { isDefined } from '@rnw-community/shared';

import type { DraftViewType } from '../type/draft-view.type.ts';
import type { DraftSchema } from '@rondo/contracts';

const nextView = (draft: typeof DraftSchema.cases.new.Type): DraftViewType => {
    if (!draft.manual) {
        return 'main';
    }

    const missing: [boolean, DraftViewType][] = [
        [isDefined(draft.localDate), 'day'],
        [isDefined(draft.venueId), 'place'],
        [isDefined(draft.localTime), 'time'],
        [draft.sized, 'size']
    ];

    return missing.find(([done]) => !done)?.[1] ?? 'main';
};

export const advance = (draft: typeof DraftSchema.cases.new.Type): typeof DraftSchema.cases.new.Type => {
    const { settings, ...rest } = draft;
    const refresh = (draft.view === 'day' || draft.view === 'time' || draft.view === 'main') && draft.chosenRules !== true;
    return { ...(refresh ? rest : draft), view: nextView(draft), notice: null, summary: null };
};
