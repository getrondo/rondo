import { isDefined } from '@rnw-community/shared';
import * as Option from 'effect/Option';

import { postIdOf } from './post-id-of.util.ts';

import type { CommunitySettingsSchema } from '@rondo/contracts';

interface KnownChats {
    readonly mainChatId: Option.Option<number>;
    readonly otherChats: (typeof CommunitySettingsSchema.fields.ingest.schema.Type)['otherChats'];
}

export const postIdIn = (
    { mainChatId, otherChats }: KnownChats,
    { chatId, messageId }: { readonly chatId: number | null; readonly messageId: number }
): Option.Option<number> => {
    const place = [Option.getOrNull(mainChatId), ...(otherChats ?? []).map(chat => chat.chatId)].indexOf(chatId);

    return !isDefined(chatId) || place !== -1 ? Option.some(postIdOf(Math.max(place, 0), messageId)) : Option.none();
};
