import { sql } from 'drizzle-orm';
import { bigint, text, index, uniqueIndex } from 'drizzle-orm/pg-core';

import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { identity } from '../constant/identity.constant.ts';

import { person } from './person.table.ts';

export const telegramAccount = identity.table(
    'telegram_account',
    {
        tgUserId: bigint('tg_user_id', { mode: 'bigint' }).primaryKey(),
        personId: ref('person_id').references(() => person.id, { onDelete: 'set null' }),
        username: text('username'),
        firstName: text('first_name').notNull(),
        lastName: text('last_name'),
        languageCode: text('language_code'),
        firstSeenAt: instant('first_seen_at').notNull().defaultNow(),
        lastSeenAt: instant('last_seen_at').notNull().defaultNow()
    },
    t => [
        index('telegram_account_person_idx').on(t.personId),
        uniqueIndex('telegram_account_username_uq')
            .on(sql`lower(${t.username})`)
            .where(sql`${t.username} is not null`)
    ]
);
