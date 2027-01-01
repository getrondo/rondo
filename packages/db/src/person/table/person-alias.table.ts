import { uuid, text, integer, numeric, uniqueIndex, index } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { aliasKindEnum } from '../constant/alias-kind-enum.constant.ts';
import { aliasResolutionEnum } from '../constant/alias-resolution-enum.constant.ts';
import { identity } from '../constant/identity.constant.ts';

import { person } from './person.table.ts';

import type { CommunityIdType, AliasIdType } from '@rondo/contracts';

export const personAlias = identity.table(
    'person_alias',
    {
        id: id().$type<AliasIdType>(),
        communityId: uuid('community_id').$type<CommunityIdType>().notNull(),
        personId: ref('person_id', () => person.id),
        guestPersonId: ref('guest_person_id', () => person.id),
        alias: text('alias').notNull(),
        aliasNorm: text('alias_norm').notNull(),
        kind: enumColumn(aliasKindEnum, 'kind').notNull().default('nickname'),
        occurrences: integer('occurrences').notNull().default(0),
        firstSeenAt: instant('first_seen_at'),
        lastSeenAt: instant('last_seen_at'),
        resolution: enumColumn(aliasResolutionEnum, 'resolution').notNull().default('unresolved'),
        // Unused: the previous release reads and writes it, a later migration drops it
        confidence: numeric('confidence', { precision: 3, scale: 2, mode: 'number' }),
        createdAt: createdAt()
    },
    t => [uniqueIndex('person_alias_norm_uq').on(t.communityId, t.aliasNorm), index('person_alias_person_idx').on(t.personId)]
);
