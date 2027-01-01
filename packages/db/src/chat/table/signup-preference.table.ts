import { sql } from 'drizzle-orm';
import { bigint, check, index, smallint, uniqueIndex } from 'drizzle-orm/pg-core';

import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { person } from '../../person/table/person.table.ts';
import { comms } from '../constant/comms.constant.ts';

export const signupPreference = comms.table(
    'signup_preference',
    {
        id: id(),
        communityId: requiredRef('community_id', () => community.id),
        personId: requiredRef('person_id', () => person.id),
        tgUserId: bigint('tg_user_id', { mode: 'bigint' }).notNull(),
        enabledAt: instant('enabled_at').notNull().defaultNow(),
        // Sunday through Saturday, or -1 for last-minute help on any day
        weekday: smallint('weekday').notNull()
    },
    t => [
        index('signup_preference_person_idx').on(t.personId),
        uniqueIndex('signup_preference_slot_uq').on(t.communityId, t.weekday, t.personId),
        check('signup_preference_weekday_ck', sql`${t.weekday} between -1 and 6`)
    ]
);
