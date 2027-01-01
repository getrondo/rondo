import { text, uniqueIndex } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { person } from '../../person/table/person.table.ts';
import { accountKindEnum } from '../constant/account-kind-enum.constant.ts';
import { finance } from '../constant/finance.constant.ts';

import type { AccountIdType } from '@rondo/contracts';

export const account = finance.table(
    'account',
    {
        id: id().$type<AccountIdType>(),
        communityId: requiredRef('community_id', () => community.id),
        kind: enumColumn(accountKindEnum, 'kind').notNull(),
        personId: ref('person_id', () => person.id, 'restrict'),
        name: text('name').notNull(),
        currency: text('currency').notNull().default('EUR'),
        createdAt: createdAt()
    },
    t => [uniqueIndex('account_person_kind_uq').on(t.communityId, t.kind, t.personId)]
);
