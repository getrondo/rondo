import { sql } from 'drizzle-orm';
import { bigint, text, check } from 'drizzle-orm/pg-core';

import { daterange } from '../../@generic/constant/daterange.constant.ts';
import { int4range } from '../../@generic/constant/int4range.constant.ts';
import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { finance } from '../constant/finance.constant.ts';
import { priceAppliesToEnum } from '../constant/price-applies-to-enum.constant.ts';
import { priceScopeEnum } from '../constant/price-scope-enum.constant.ts';

export const priceRule = finance.table(
    'price_rule',
    {
        id: id(),
        communityId: requiredRef('community_id', () => community.id),
        scope: enumColumn(priceScopeEnum, 'scope').notNull(),
        scopeId: ref('scope_id'),
        appliesTo: enumColumn(priceAppliesToEnum, 'applies_to').notNull().default('field'),
        amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
        headcount: int4range('headcount'),
        valid: daterange('valid').notNull(),
        note: text('note'),
        createdAt: createdAt()
    },
    t => [check('price_rule_amount_ck', sql`${t.amountCents} >= 0`)]
);
