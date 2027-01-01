import { isDefined } from '@rnw-community/shared';

import { emptyDraft } from '../constant/empty-draft.constant.ts';

import { candidatesOf } from './candidates-of.util.ts';
import { fromCandidate } from './from-candidate.util.ts';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { ActionSchema, DraftSchema } from '@rondo/contracts';

export const startDraft = (
    data: NewGameDataInterface,
    action?: typeof ActionSchema.cases.create_session.Type
): typeof DraftSchema.cases.new.Type => {
    if (isDefined(action)) {
        const audience = isDefined(action.chatId) && data.chats.some(chat => chat.id === action.chatId) ? [action.chatId] : [];

        return {
            ...emptyDraft,
            localDate: action.localDate,
            localTime: action.localTime,
            venueId: action.venueId,
            fields: action.fieldsPlanned ?? null,
            minimum: action.capacityMin,
            places: action.capacityMax,
            sized: true,
            custom: true,
            note: action.note ?? null,
            audience
        };
    }

    const [first] = candidatesOf(data);

    return isDefined(first) ? fromCandidate(first, data, null) : { ...emptyDraft, manual: true, view: 'day', notice: 'tooLittle' };
};
