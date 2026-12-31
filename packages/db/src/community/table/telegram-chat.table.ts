import { bigint, text, jsonb, boolean, index } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { chatKindEnum } from '../constant/chat-kind-enum.constant.ts';
import { chatPurposeEnum } from '../constant/chat-purpose-enum.constant.ts';
import { org } from '../constant/org.constant.ts';

import { activity } from './activity.table.ts';
import { community } from './community.table.ts';

export const telegramChat = org.table(
    'telegram_chat',
    {
        chatId: bigint('chat_id', { mode: 'bigint' }).primaryKey(),
        communityId: requiredRef('community_id', () => community.id),
        activityId: ref('activity_id').references(() => activity.id, { onDelete: 'set null' }),
        kind: enumColumn(chatKindEnum, 'kind').notNull(),
        purpose: enumColumn(chatPurposeEnum, 'purpose').notNull().default('main'),
        title: text('title').notNull(),
        topicId: bigint('topic_id', { mode: 'number' }),
        botRights: jsonb('bot_rights').notNull().default({}),
        isPosting: boolean('is_posting').notNull().default(false),
        isMentioning: boolean('is_mentioning').notNull().default(false),
        createdAt: createdAt()
    },
    t => [index('telegram_chat_community_idx').on(t.communityId)]
);
