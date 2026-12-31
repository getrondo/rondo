import { boolean, primaryKey, uniqueIndex } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { person } from '../../person/table/person.table.ts';
import { session } from '../../session/table/session.table.ts';
import { assignedByEnum } from '../constant/assigned-by-enum.constant.ts';
import { play } from '../constant/play.constant.ts';

import { team } from './team.table.ts';

export const teamMember = play.table(
    'team_member',
    {
        teamId: requiredRef('team_id', () => team.id),
        sessionId: requiredRef('session_id', () => session.id),
        personId: requiredRef('person_id', () => person.id, 'restrict'),
        isGk: boolean('is_gk').notNull().default(false),
        isCaptain: boolean('is_captain').notNull().default(false),
        isNewcomer: boolean('is_newcomer').notNull().default(false),
        assignedBy: enumColumn(assignedByEnum, 'assigned_by').notNull().default('organizer')
    },
    t => [primaryKey({ columns: [t.teamId, t.personId] }), uniqueIndex('team_member_session_person_uq').on(t.sessionId, t.personId)]
);
