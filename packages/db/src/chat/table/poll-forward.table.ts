import { text, bigint, uuid, primaryKey } from 'drizzle-orm/pg-core';

import { instant } from '../../@generic/util/instant.util.ts';
import { comms } from '../constant/comms.constant.ts';

import { telegramPoll } from './telegram-poll.table.ts';

export const pollForward = comms.table(
    'poll_forward',
    {
        pollId: text('poll_id')
            .notNull()
            .references(() => telegramPoll.pollId, { onDelete: 'cascade' }),
        chatId: bigint('chat_id', { mode: 'bigint' }).notNull(),
        messageId: bigint('message_id', { mode: 'number' }),
        topicId: bigint('topic_id', { mode: 'number' }),
        token: uuid('token').notNull().defaultRandom(),
        claimedAt: instant('claimed_at').notNull().defaultNow()
    },
    t => [primaryKey({ columns: [t.pollId, t.chatId] })]
);
