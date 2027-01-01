import { uuid, index } from 'drizzle-orm/pg-core';

import { daterange } from '../../@generic/constant/daterange.constant.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { aliasLinkMethodEnum } from '../constant/alias-link-method-enum.constant.ts';
import { aliasLinkStatusEnum } from '../constant/alias-link-status-enum.constant.ts';
import { identity } from '../constant/identity.constant.ts';

import { personAlias } from './person-alias.table.ts';
import { person } from './person.table.ts';

import type { CommunityIdType } from '@rondo/contracts';

export const aliasLink = identity.table(
    'alias_link',
    {
        id: id(),
        communityId: uuid('community_id').$type<CommunityIdType>().notNull(),
        aliasId: requiredRef('alias_id', () => personAlias.id),
        personId: requiredRef('person_id', () => person.id),
        during: daterange('during').notNull(),
        method: enumColumn(aliasLinkMethodEnum, 'method').notNull(),
        status: enumColumn(aliasLinkStatusEnum, 'status').notNull(),
        decidedBy: ref('decided_by', () => person.id),
        decidedAt: instant('decided_at')
    },
    t => [index('alias_link_alias_idx').on(t.aliasId), index('alias_link_person_idx').on(t.personId)]
);
