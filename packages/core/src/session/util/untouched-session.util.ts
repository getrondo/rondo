import * as tables from '@rondo/db';
import { and, eq, sql } from 'drizzle-orm';

import type { SessionIdType } from '@rondo/contracts';

const { session, gameRules, gameOffer } = tables;
const roster = [tables.sessionChange, tables.signup, tables.attendance, tables.lineupEntry, tables.lineupDelivery];
const teams = [tables.teamDraft, tables.team, tables.teamMember, tables.match, tables.ratingEvent, tables.gameEntry];
const history = [tables.gamePost, tables.ledgerTxn, tables.importedPoll, tables.telegramPoll, tables.pollVote];

// Creation also writes the rules and links a matching offer. Only the original versions can be undone
export const untouchedSession = (sessionId: SessionIdType, version: string) =>
    and(
        eq(session.id, sessionId),
        sql`${session}.xmin::text = ${version}`,
        sql`exists (select 1 from ${gameRules} where ${gameRules.sessionId} = ${session.id} and xmin = ${session}.xmin)`,
        sql`not exists (select 1 from ${gameOffer} where ${gameOffer.sessionId} = ${session.id} and xmin <> ${session}.xmin)`,
        ...[...roster, ...teams, ...history].map(table => sql`not exists (select 1 from ${table} where ${table.sessionId} = ${session.id})`)
    );
