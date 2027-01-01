import { isDefined } from '@rnw-community/shared';
import { AwaitingEnum, type DraftSchema } from '@rondo/contracts';

import type { DraftViewType } from '../type/draft-view.type.ts';

const awaitingByView: Partial<Record<DraftViewType, AwaitingEnum>> = {
    main: AwaitingEnum.PREVIEW,
    day: AwaitingEnum.DATE,
    time: AwaitingEnum.TIME,
    size: AwaitingEnum.PLACES,
    note: AwaitingEnum.NOTE,
    venue_name: AwaitingEnum.VENUE_NAME,
    map: AwaitingEnum.VENUE_MAP,
    address: AwaitingEnum.VENUE_MAP
};

export const awaitingOf = (draft: typeof DraftSchema.cases.new.Type): AwaitingEnum | null => {
    if (isDefined(draft.rule)) {
        return draft.rule === 'm' || draft.rule === 'l' ? AwaitingEnum.DURATION : null;
    }
    return awaitingByView[draft.view] ?? null;
};
