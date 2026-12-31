import { isDefined } from '@rnw-community/shared';
import { GroupSettingsService, CommunityService } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { isTopicAwaited } from '../menu/groups/topic-awaited';

import type { MessageType, TelegramUpdateType } from '@rondo/telegram';

const chatOf = (update: TelegramUpdateType) => {
    if ('message' in update) {
        return update.message.chat;
    }

    return 'chat_member' in update ? update.chat_member.chat : null;
};

const isExpected = Effect.fn('Bot.isExpected')(function* ({ chat, from, migrate_to_chat_id: migratedTo }: MessageType) {
    const groupSettingsService = yield* GroupSettingsService;

    if (isDefined(migratedTo)) {
        const known = yield* groupSettingsService.findKnownChat(chat.id);

        return Option.isSome(known);
    }

    return isDefined(from) && (yield* isTopicAwaited(from.id, chat.id));
});

// What is said in a chat the bot was not linked to is none of its business: nothing is stored, not even the update
export const isForeign = Effect.fn('Bot.isForeign')(function* (update: TelegramUpdateType) {
    const communityService = yield* CommunityService;

    const chat = chatOf(update);

    if (!isDefined(chat) || chat.type === 'private') {
        return false;
    }

    const linked = yield* communityService.findLinkedChat(BigInt(chat.id));

    return Option.isNone(linked) && !('message' in update && (yield* isExpected(update.message)));
});
