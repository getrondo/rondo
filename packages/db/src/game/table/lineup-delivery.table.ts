import { bigint, text, uuid, primaryKey } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { session } from '../../session/table/session.table.ts';
import { lineupDeliveryStatusEnum } from '../constant/lineup-delivery-status-enum.constant.ts';
import { play } from '../constant/play.constant.ts';

export const lineupDelivery = play.table(
    'lineup_delivery',
    {
        sessionId: requiredRef('session_id', () => session.id),
        chatId: bigint('chat_id', { mode: 'bigint' }).notNull(),
        topicId: bigint('topic_id', { mode: 'number' }),
        messageId: bigint('message_id', { mode: 'number' }),
        text: text('text'),
        status: enumColumn(lineupDeliveryStatusEnum, 'status').notNull(),
        token: uuid('token').notNull().defaultRandom(),
        updatedAt: updatedAt()
    },
    t => [primaryKey({ columns: [t.sessionId, t.chatId] })]
);
