import { sql } from 'drizzle-orm';
import { uuid, bigint, text, check } from 'drizzle-orm/pg-core';

import { daterange } from '../../@generic/constant/daterange.constant.ts';
import { int4range } from '../../@generic/constant/int4range.constant.ts';
import { createdAt } from '../../@generic/util/created-at.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { finance } from '../constant/finance.constant.ts';
import { priceAppliesToEnum } from '../constant/price-applies-to-enum.constant.ts';
import { priceScopeEnum } from '../constant/price-scope-enum.constant.ts';
import { PriceAppliesToEnum } from '../enum/price-applies-to.enum.ts';

import type { ActivityIdType, CommunityIdType, SeriesIdType, SessionIdType, VenueIdType } from '@rondo/contracts';

export const priceRule = finance.table(
    'price_rule',
    {
        id: id(),
        communityId: requiredRef('community_id', () => community.id),
        scope: priceScopeEnum('scope').notNull(),
        scopeId: uuid('scope_id').$type<CommunityIdType | ActivityIdType | SeriesIdType | VenueIdType | SessionIdType>(),
        appliesTo: priceAppliesToEnum('applies_to').notNull().default(PriceAppliesToEnum.FIELD),
        amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
        headcount: int4range('headcount'),
        valid: daterange('valid').notNull(),
        note: text('note'),
        createdAt: createdAt()
    },
    t => [check('price_rule_amount_ck', sql`${t.amountCents} >= 0`)]
);
