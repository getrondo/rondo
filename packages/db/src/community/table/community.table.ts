import { text, jsonb, bigint } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { localeEnum } from '../../person/constant/locale-enum.constant.ts';
import { StoredLocaleEnum } from '../../person/enum/stored-locale.enum.ts';
import { telegramAccount } from '../../person/table/telegram-account.table.ts';
import { org } from '../constant/org.constant.ts';

import type { CommunityIdType } from '@rondo/contracts';

export const community = org.table('community', {
    id: id().$type<CommunityIdType>(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    timezone: text('timezone').notNull().default('Europe/Vienna'),
    currency: text('currency').notNull().default('EUR'),
    defaultLocale: localeEnum('default_locale').notNull().default(StoredLocaleEnum.UK),
    settings: jsonb('settings').notNull().default({}),
    approverTgUserId: bigint('approver_tg_user_id', { mode: 'bigint' }).references(() => telegramAccount.tgUserId, {
        onDelete: 'set null'
    }),
    liveSince: instant('live_since'),
    createdAt: createdAt(),
    updatedAt: updatedAt()
});
