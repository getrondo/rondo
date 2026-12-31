import { text, bigint, jsonb, index } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { session } from '../../session/table/session.table.ts';
import { comms } from '../constant/comms.constant.ts';

import type { PollOptionsSchema } from '@rondo/contracts';

export const telegramPoll = comms.table(
    'telegram_poll',
    {
        pollId: text('poll_id').primaryKey(),
        chatId: bigint('chat_id', { mode: 'bigint' }).notNull(),
        messageId: bigint('message_id', { mode: 'number' }).notNull(),
        sessionId: requiredRef('session_id', () => session.id),
        options: jsonb('options').$type<typeof PollOptionsSchema.Encoded>().notNull(),
        closedAt: instant('closed_at'),
        createdAt: createdAt()
    },
    t => [index('telegram_poll_session_idx').on(t.sessionId)]
);
