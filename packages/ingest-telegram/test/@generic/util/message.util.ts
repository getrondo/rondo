import { isString } from '@rnw-community/shared';
import * as DateTime from 'effect/DateTime';

import type { TelegramMessageType } from '@rondo/core';

export const message = (id: number, sentAt: string, content: string | Partial<TelegramMessageType>): TelegramMessageType => ({
    id,
    kind: 'message',
    sentAt: DateTime.toDate(DateTime.makeUnsafe(sentAt)),
    author: 'Org',
    media: [],
    ...(isString(content) ? { text: content } : content)
});
