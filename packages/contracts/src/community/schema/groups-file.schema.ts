import * as Schema from 'effect/Schema';

import { ChatPurposeEnum } from '../enum/chat-purpose.enum.ts';

const chat = Schema.Struct({
    chatId: Schema.Int,
    title: Schema.String,
    purpose: Schema.Literals([ChatPurposeEnum.MAIN, ChatPurposeEnum.OTHER]),
    weekdays: Schema.Array(Schema.Literals(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'])),
    topicId: Schema.optional(Schema.Int)
});

export const GroupsFileSchema = Schema.Struct({
    slug: Schema.String,
    approverTgUserId: Schema.Int,
    chats: Schema.Array(chat).check(
        Schema.makeFilter(
            chats =>
                new Set(chats.map(item => item.chatId)).size === chats.length &&
                chats.filter(item => item.purpose === ChatPurposeEnum.MAIN).length <= 1
        )
    )
});
