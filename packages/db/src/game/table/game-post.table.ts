import { bigint, text, primaryKey } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { session } from '../../session/table/session.table.ts';
import { gamePostKind } from '../constant/game-post-kind.constant.ts';
import { lineupDeliveryStatusEnum } from '../constant/lineup-delivery-status-enum.constant.ts';
import { play } from '../constant/play.constant.ts';

export const gamePost = play.table(
    'game_post',
    {
        sessionId: requiredRef('session_id', () => session.id),
        kind: enumColumn(gamePostKind, 'kind').notNull().default('record'),
        chatId: bigint('chat_id', { mode: 'bigint' }),
        topicId: bigint('topic_id', { mode: 'number' }),
        messageId: bigint('message_id', { mode: 'number' }),
        status: enumColumn(lineupDeliveryStatusEnum, 'status'),
        shown: text('shown'),
        editingAt: instant('editing_at'),
        nextEditAt: instant('next_edit_at'),
        refreshAt: instant('refresh_at'),
        updatedAt: updatedAt()
    },
    t => [primaryKey({ columns: [t.sessionId, t.kind] })]
);
