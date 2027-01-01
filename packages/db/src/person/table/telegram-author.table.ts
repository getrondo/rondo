import { uuid, text, bigint, integer, uniqueIndex } from 'drizzle-orm/pg-core';

import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { identity } from '../constant/identity.constant.ts';

import { person } from './person.table.ts';

import type { CommunityIdType } from '@rondo/contracts';

export const telegramAuthor = identity.table(
    'telegram_author',
    {
        id: id(),
        communityId: uuid('community_id').$type<CommunityIdType>().notNull(),
        displayName: text('display_name').notNull(),
        tgUserId: bigint('tg_user_id', { mode: 'bigint' }),
        personId: ref('person_id', () => person.id),
        messageCount: integer('message_count').notNull().default(0),
        firstSeenAt: instant('first_seen_at').notNull(),
        lastSeenAt: instant('last_seen_at').notNull()
    },
    t => [uniqueIndex('telegram_author_name_uq').on(t.communityId, t.displayName)]
);
