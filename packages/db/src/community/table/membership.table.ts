import { primaryKey } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { person } from '../../person/table/person.table.ts';
import { membershipStatusEnum } from '../constant/membership-status-enum.constant.ts';
import { org } from '../constant/org.constant.ts';

import { community } from './community.table.ts';

export const membership = org.table(
    'membership',
    {
        communityId: requiredRef('community_id', () => community.id),
        personId: requiredRef('person_id', () => person.id),
        status: enumColumn(membershipStatusEnum, 'status').notNull().default('active'),
        joinedAt: instant('joined_at'),
        leftAt: instant('left_at'),
        invitedByPersonId: ref('invited_by_person_id').references(() => person.id, { onDelete: 'set null' }),
        sponsorPersonId: ref('sponsor_person_id').references(() => person.id, { onDelete: 'set null' })
    },
    t => [primaryKey({ columns: [t.communityId, t.personId] })]
);
