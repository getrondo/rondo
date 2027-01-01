import { isDefined } from '@rnw-community/shared';
import { timeChoices, rankTimes } from '@rondo/core';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema } from '@rondo/contracts';

export const timesAhead = (draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface): string[] => {
    const localDate = draft.localDate ?? data.today;
    const times = isDefined(draft.localTime)
        ? timeChoices(data.history, draft.venueId, { localDate, current: draft.localTime })
        : rankTimes(data.history, draft.venueId, localDate).slice(0, 6).toSorted();

    return times.filter(time => localDate !== data.today || time > data.nowTime);
};
