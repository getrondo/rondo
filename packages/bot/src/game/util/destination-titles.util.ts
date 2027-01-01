import { audienceOfDraft } from './audience-of-draft.util.ts';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema } from '@rondo/contracts';

export const destinationTitles = (draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface): string[] => {
    const audience = audienceOfDraft(draft, data);

    return data.chats.filter(chat => audience.includes(chat.id)).map(chat => chat.title);
};
