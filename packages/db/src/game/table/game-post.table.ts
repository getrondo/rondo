import { bigint, text, primaryKey, uniqueIndex } from 'drizzle-orm/pg-core';

import { instant } from '../../@generic/util/instant.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { session } from '../../session/table/session.table.ts';
import { gamePostKind } from '../constant/game-post-kind.constant.ts';
import { lineupDeliveryStatusEnum } from '../constant/lineup-delivery-status-enum.constant.ts';
import { play } from '../constant/play.constant.ts';
import { GamePostKindEnum } from '../enum/game-post-kind.enum.ts';

export const gamePost = play.table(
    'game_post',
    {
        sessionId: requiredRef('session_id', () => session.id),
        kind: gamePostKind('kind').notNull().default(GamePostKindEnum.RECORD),
        chatId: bigint('chat_id', { mode: 'bigint' }),
        topicId: bigint('topic_id', { mode: 'number' }),
        messageId: bigint('message_id', { mode: 'number' }),
        status: lineupDeliveryStatusEnum('status'),
        shown: text('shown'),
        memory: text('memory'),
        memoryMonth: text('memory_month'),
        editingAt: instant('editing_at'),
        nextEditAt: instant('next_edit_at'),
        refreshAt: instant('refresh_at'),
        updatedAt: updatedAt()
    },
    t => [primaryKey({ columns: [t.sessionId, t.kind] }), uniqueIndex('game_post_memory_month_uq').on(t.memoryMonth)]
);
