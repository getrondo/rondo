import { sql } from 'drizzle-orm';
import { bigint, smallint, text, boolean, uniqueIndex, index, check } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { personAlias } from '../../person/table/person-alias.table.ts';
import { person } from '../../person/table/person.table.ts';
import { telegramAccount } from '../../person/table/telegram-account.table.ts';
import { session } from '../../session/table/session.table.ts';
import { entryResolutionEnum } from '../constant/entry-resolution-enum.constant.ts';
import { play } from '../constant/play.constant.ts';

import type { LineupEntryIdType } from '@rondo/contracts';

export const lineupEntry = play.table(
    'lineup_entry',
    {
        id: id().$type<LineupEntryIdType>(),
        sessionId: requiredRef('session_id', () => session.id),
        chatId: bigint('chat_id', { mode: 'number' }),
        messageId: bigint('message_id', { mode: 'number' }).notNull(),
        teamOrdinal: smallint('team_ordinal').notNull(),
        position: smallint('position').notNull(),
        raw: text('raw'),
        aliasId: ref('alias_id', () => personAlias.id),
        tgUserId: bigint('tg_user_id', { mode: 'bigint' }).references(() => telegramAccount.tgUserId, { onDelete: 'set null' }),
        personId: ref('person_id', () => person.id, 'restrict'),
        guestOfPersonId: ref('guest_of_person_id', () => person.id, 'restrict'),
        resolvedBy: enumColumn(entryResolutionEnum, 'resolved_by').notNull(),
        isGk: boolean('is_gk').notNull().default(false),
        isNewcomer: boolean('is_newcomer').notNull().default(false),
        isGuest: boolean('is_guest').notNull().default(false),
        isTeamUndecided: boolean('is_team_undecided').notNull().default(false)
    },
    t => [
        uniqueIndex('lineup_entry_position_uq').on(t.sessionId, t.teamOrdinal, t.position),
        index('lineup_entry_alias_idx').on(t.aliasId),
        index('lineup_entry_person_idx').on(t.personId),
        check('lineup_entry_player_ck', sql`case when ${t.isGuest} then ${t.personId} is null else ${t.guestOfPersonId} is null end`)
    ]
);
