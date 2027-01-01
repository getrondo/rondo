import { text, bigint, primaryKey, index } from 'drizzle-orm/pg-core';

import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { telegramAccount } from '../../person/table/telegram-account.table.ts';
import { session } from '../../session/table/session.table.ts';
import { comms } from '../constant/comms.constant.ts';

import type { VoteChoiceEnum } from '@rondo/contracts';

export const pollVote = comms.table(
    'poll_vote',
    {
        pollId: text('poll_id').notNull(),
        tgUserId: bigint('tg_user_id', { mode: 'bigint' })
            .notNull()
            .references(() => telegramAccount.tgUserId, { onDelete: 'cascade' }),
        sessionId: ref('session_id', () => session.id),
        choice: text('choice').$type<VoteChoiceEnum>().notNull(),
        votedAt: instant('voted_at')
    },
    t => [primaryKey({ columns: [t.pollId, t.tgUserId] }), index('poll_vote_session_idx').on(t.sessionId)]
);
