import { boolean, uniqueIndex } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { person } from '../../person/table/person.table.ts';
import { scheduling } from '../constant/scheduling.constant.ts';
import { signupPriorityEnum } from '../constant/signup-priority-enum.constant.ts';
import { signupRoleEnum } from '../constant/signup-role-enum.constant.ts';
import { signupStatusEnum } from '../constant/signup-status-enum.constant.ts';

import { session } from './session.table.ts';

import type { SignupIdType } from '@rondo/contracts';

export const signup = scheduling.table(
    'signup',
    {
        id: id().$type<SignupIdType>(),
        sessionId: requiredRef('session_id', () => session.id),
        personId: requiredRef('person_id', () => person.id, 'restrict'),
        role: enumColumn(signupRoleEnum, 'role').notNull().default('field'),
        status: enumColumn(signupStatusEnum, 'status').notNull(),
        guestOfPersonId: ref('guest_of_person_id', () => person.id),
        isGuest: boolean('is_guest').notNull().default(false),
        priority: enumColumn(signupPriorityEnum, 'priority').notNull().default('normal'),
        createdAt: createdAt(),
        updatedAt: updatedAt()
    },
    t => [uniqueIndex('signup_session_person_uq').on(t.sessionId, t.personId)]
);
