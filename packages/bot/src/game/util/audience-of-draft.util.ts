import { isNotEmptyArray, isDefined } from '@rnw-community/shared';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema } from '@rondo/contracts';

export const audienceOfDraft = (draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface): readonly string[] => {
    if (isNotEmptyArray(draft.audience)) {
        return draft.audience;
    }

    const [first] = data.chats;

    return isDefined(first) ? [first.id] : [data.selfChatId];
};
