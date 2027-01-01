import { isDefined } from '@rnw-community/shared';

import { audienceOfDraft } from './audience-of-draft.util.ts';
import { draftMinimum } from './draft-minimum.util.ts';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema, ActionSchema } from '@rondo/contracts';

export const actionOf = (
    draft: typeof DraftSchema.cases.new.Type,
    announce: boolean,
    data: NewGameDataInterface
): typeof ActionSchema.Type => {
    const [first] = draft.targets;
    const chatId = first?.id ?? audienceOfDraft(draft, data)[0] ?? data.selfChatId;
    const target = chatId === data.selfChatId ? { chatId } : { chatId, topicId: first?.topicId ?? null };

    return isDefined(draft.sessionId)
        ? { _tag: 'announce_session', sessionId: draft.sessionId, ...target }
        : {
              _tag: 'create_session',
              localDate: draft.localDate ?? '',
              localTime: draft.localTime ?? '',
              venueId: draft.venueId,
              capacityMin: draftMinimum(draft, data),
              capacityMax: draft.places,
              fieldsPlanned: draft.fields,
              settings: draft.settings,
              customCapacity: draft.custom,
              title: null,
              note: draft.note,
              announce,
              ...(announce ? target : {})
          };
};
