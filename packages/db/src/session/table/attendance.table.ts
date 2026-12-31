import { smallint, primaryKey, index } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { recordSourceEnum } from '../../person/constant/record-source-enum.constant.ts';
import { person } from '../../person/table/person.table.ts';
import { attendanceOutcomeEnum } from '../constant/attendance-outcome-enum.constant.ts';
import { scheduling } from '../constant/scheduling.constant.ts';

import { session } from './session.table.ts';

export const attendance = scheduling.table(
    'attendance',
    {
        sessionId: requiredRef('session_id', () => session.id),
        personId: requiredRef('person_id', () => person.id, 'restrict'),
        outcome: enumColumn(attendanceOutcomeEnum, 'outcome').notNull(),
        lateMinutes: smallint('late_minutes'),
        recordedBy: ref('recorded_by').references(() => person.id, { onDelete: 'set null' }),
        source: enumColumn(recordSourceEnum, 'source').notNull().default('bot')
    },
    t => [primaryKey({ columns: [t.sessionId, t.personId] }), index('attendance_person_idx').on(t.personId)]
);
