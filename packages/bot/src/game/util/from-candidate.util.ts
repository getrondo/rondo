import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { type GameCandidateType, isUsualDay, weekdayOf } from '@rondo/core';

import { emptyDraft } from '../constant/empty-draft.constant.ts';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema } from '@rondo/contracts';

export const fromCandidate = (
    candidate: GameCandidateType,
    data: NewGameDataInterface,
    kept: typeof DraftSchema.cases.new.Type | null
): typeof DraftSchema.cases.new.Type => {
    const linked = candidate.audience.filter(chatId => data.chats.some(chat => chat.id === chatId));
    const usual = data.chats.filter(chat => isUsualDay(chat, weekdayOf(candidate.localDate))).map(chat => chat.id);
    const grouped = isNotEmptyArray(linked) ? linked : usual;
    const remembered = data.lastChatId === data.selfChatId ? [data.selfChatId] : grouped;
    const audience = isDefined(kept) && isNotEmptyArray(kept.audience) ? kept.audience : remembered;
    const size = isDefined(kept) && kept.custom ? { fields: kept.fields, minimum: kept.minimum, places: kept.places, custom: true } : {};

    return candidate._tag === 'new'
        ? {
              ...emptyDraft,
              localDate: candidate.localDate,
              localTime: candidate.localTime,
              venueId: candidate.venueId,
              sized: kept?.custom === true,
              audience,
              ...size,
              ...(kept?.chosenRules === true ? { settings: kept.settings, chosenRules: true } : {}),
              ...(kept?.chosenFields === true ? { fields: kept.fields, chosenFields: true } : {})
          }
        : { ...emptyDraft, localDate: candidate.localDate, sessionId: candidate.sessionId, audience };
};
