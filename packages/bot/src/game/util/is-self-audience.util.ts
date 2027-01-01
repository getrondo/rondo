import { audienceOfDraft } from './audience-of-draft.util.ts';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema } from '@rondo/contracts';

export const isSelfAudience = (draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface): boolean =>
    audienceOfDraft(draft, data)[0] === data.selfChatId;
