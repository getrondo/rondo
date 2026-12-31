import { sql } from 'drizzle-orm';
import { index } from 'drizzle-orm/pg-core';

import { tstzrange } from '../../@generic/constant/tstzrange.constant.ts';
import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { person } from '../../person/table/person.table.ts';
import { org } from '../constant/org.constant.ts';
import { roleEnum } from '../constant/role-enum.constant.ts';
import { scopeTypeEnum } from '../constant/scope-type-enum.constant.ts';

import { community } from './community.table.ts';

export const roleGrant = org.table(
    'role_grant',
    {
        id: id(),
        communityId: requiredRef('community_id', () => community.id),
        personId: requiredRef('person_id', () => person.id),
        role: enumColumn(roleEnum, 'role').notNull(),
        scopeType: enumColumn(scopeTypeEnum, 'scope_type').notNull().default('community'),
        scopeId: ref('scope_id'),
        valid: tstzrange('valid')
            .notNull()
            .default(sql`'(,)'`),
        grantedBy: ref('granted_by').references(() => person.id, { onDelete: 'set null' }),
        createdAt: createdAt()
    },
    t => [index('role_grant_person_idx').on(t.communityId, t.personId)]
);
