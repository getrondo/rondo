import { chatRange } from '../constant/chat-range.constant.ts';

import type { CommunitySettingsSchema } from '@rondo/contracts';

export const sourceOf = (otherChats: (typeof CommunitySettingsSchema.fields.ingest.schema.Type)['otherChats'], postId: number) => ({
    chatId: otherChats?.[Math.floor(postId / chatRange) - 1]?.chatId ?? null,
    messageId: postId % chatRange
});
