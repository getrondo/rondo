import { sql } from 'drizzle-orm';
import { bigint, boolean, index, primaryKey, text, uniqueIndex } from 'drizzle-orm/pg-core';

import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { person } from '../../person/table/person.table.ts';
import { session } from '../../session/table/session.table.ts';
import { comms } from '../constant/comms.constant.ts';

import { signupPreference } from './signup-preference.table.ts';

import type { SignupNoticeKindEnum } from '../enum/signup-notice-kind.enum.ts';

export const signupNotice = comms.table(
    'signup_notice',
    {
        sessionId: requiredRef('session_id', () => session.id),
        personId: requiredRef('person_id', () => person.id),
        kind: text('kind').$type<SignupNoticeKindEnum>().notNull(),
        preferenceId: ref('preference_id', () => signupPreference.id),
        tgUserId: bigint('tg_user_id', { mode: 'bigint' }).notNull(),
        startsAt: instant('starts_at').notNull(),
        pollId: text('poll_id').notNull(),
        claimedAt: instant('claimed_at'),
        retired: boolean('retired').notNull().default(false),
        refused: boolean('refused').notNull().default(false),
        messageId: bigint('message_id', { mode: 'number' }),
        answeredAt: instant('answered_at'),
        automaticVersion: text('automatic_version'),
        skipped: boolean('skipped').notNull().default(false)
    },
    t => [
        primaryKey({ columns: [t.sessionId, t.kind, t.personId] }),
        uniqueIndex('signup_notice_prompt_uq')
            .on(t.sessionId)
            .where(sql`${t.kind} = 'prompt'`),
        index('signup_notice_person_idx').on(t.personId),
        index('signup_notice_preference_idx').on(t.preferenceId)
    ]
);
