import { bigint, text, index } from 'drizzle-orm/pg-core';

import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { assistantRoleEnum } from '../constant/assistant-role-enum.constant.ts';
import { comms } from '../constant/comms.constant.ts';

export const assistantMessage = comms.table(
    'assistant_message',
    {
        id: id(),
        tgUserId: bigint('tg_user_id', { mode: 'bigint' }).notNull(),
        role: assistantRoleEnum('role').notNull(),
        content: text('content').notNull(),
        at: instant('at').notNull().defaultNow()
    },
    t => [index('assistant_message_user_idx').on(t.tgUserId, t.at)]
);
