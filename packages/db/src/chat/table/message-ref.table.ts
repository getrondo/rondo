import { uuid, bigint, text, primaryKey, index } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { comms } from '../constant/comms.constant.ts';
import { messagePurposeEnum } from '../constant/message-purpose-enum.constant.ts';

import type { SessionIdType } from '@rondo/contracts';

export const messageRef = comms.table(
    'message_ref',
    {
        chatId: bigint('chat_id', { mode: 'bigint' }).notNull(),
        messageId: bigint('message_id', { mode: 'number' }).notNull(),
        purpose: enumColumn(messagePurposeEnum, 'purpose').notNull(),
        entityType: text('entity_type').notNull(),
        entityId: uuid('entity_id').$type<SessionIdType>().notNull(),
        createdAt: createdAt()
    },
    t => [primaryKey({ columns: [t.chatId, t.messageId] }), index('message_ref_entity_idx').on(t.entityType, t.entityId)]
);
