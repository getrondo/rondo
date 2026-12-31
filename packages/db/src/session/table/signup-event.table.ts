import { boolean, index } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { person } from '../../person/table/person.table.ts';
import { scheduling } from '../constant/scheduling.constant.ts';
import { signupStatusEnum } from '../constant/signup-status-enum.constant.ts';

import { signup } from './signup.table.ts';

export const signupEvent = scheduling.table(
    'signup_event',
    {
        id: id(),
        signupId: requiredRef('signup_id', () => signup.id),
        at: instant('at').notNull().defaultNow(),
        fromStatus: enumColumn(signupStatusEnum, 'from_status'),
        toStatus: enumColumn(signupStatusEnum, 'to_status').notNull(),
        actorPersonId: ref('actor_person_id').references(() => person.id, { onDelete: 'set null' }),
        late: boolean('late').notNull().default(false)
    },
    t => [index('signup_event_signup_idx').on(t.signupId, t.at)]
);
