import { text, bigint, smallint, index } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { session } from '../../session/table/session.table.ts';
import { comms } from '../constant/comms.constant.ts';
import { importedPollKindEnum } from '../constant/imported-poll-kind-enum.constant.ts';

export const importedPoll = comms.table(
    'imported_poll',
    {
        pollId: text('poll_id').primaryKey(),
        communityId: requiredRef('community_id', () => community.id),
        sessionId: ref('session_id').references(() => session.id, { onDelete: 'set null' }),
        chatId: bigint('chat_id', { mode: 'number' }),
        messageId: bigint('message_id', { mode: 'number' }).notNull(),
        postedAt: instant('posted_at').notNull(),
        kind: enumColumn(importedPollKindEnum, 'kind').notNull(),
        answers: smallint('answers').notNull()
    },
    t => [index('imported_poll_session_idx').on(t.sessionId), index('imported_poll_community_idx').on(t.communityId)]
);
