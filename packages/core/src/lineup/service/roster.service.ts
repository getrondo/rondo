import { isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, type CommunityIdType, RecordSourceEnum } from '@rondo/contracts';
import { DbService, attendance, lineupEntry, session, team, teamMember } from '@rondo/db';
import { sql, and, inArray, ne, not } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

const isPublished = (sessionId: typeof teamMember.sessionId | typeof lineupEntry.sessionId) =>
    sql`exists (select 1 from play.team_member published where published.session_id = ${sessionId} and published.assigned_by = 'balancer')`;

export class RosterService extends Context.Service<RosterService>()('@rondo/core/RosterService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const alignGuests = Effect.fn('RosterService.alignGuests')(function* (communityId: CommunityIdType) {
            yield* db.execute(sql`
        update play.lineup_entry guest set guest_of_person_id = coalesce((
            select (array_agg(host.person_id))[1] from play.lineup_entry host
            where host.session_id = guest.session_id and host.alias_id = guest.alias_id and not host.is_guest
            having count(*) = 1
        ), alias.person_id)
        from identity.person_alias alias
        where alias.id = guest.alias_id and guest.is_guest and alias.community_id = ${communityId}::uuid
    `);
        });

        const sync = Effect.fn('RosterService.sync')(function* (sessionIds: readonly SessionIdType[]) {
            if (!isNotEmptyArray(sessionIds)) {
                return;
            }

            const players = and(
                inArray(lineupEntry.sessionId, [...sessionIds]),
                sql`${lineupEntry.personId} is not null`,
                ne(lineupEntry.teamOrdinal, 0)
            );

            yield* db.delete(teamMember).where(and(inArray(teamMember.sessionId, [...sessionIds]), not(isPublished(teamMember.sessionId))));
            yield* db.execute(sql`
        insert into ${teamMember} (team_id, session_id, person_id, is_gk, is_newcomer, assigned_by)
        select distinct on (${lineupEntry.sessionId}, ${lineupEntry.personId})
            ${team.id}, ${lineupEntry.sessionId}, ${lineupEntry.personId}, ${lineupEntry.isGk}, ${lineupEntry.isNewcomer},
            (case when ${session.source} = 'import' then 'import' else 'organizer' end)::play.assigned_by
        from ${lineupEntry}
        join ${team} on ${team.sessionId} = ${lineupEntry.sessionId} and ${team.ordinal} = ${lineupEntry.teamOrdinal}
        join ${session} on ${session.id} = ${lineupEntry.sessionId}
        where ${players} and not ${lineupEntry.isTeamUndecided} and not ${isPublished(lineupEntry.sessionId)}
        order by ${lineupEntry.sessionId}, ${lineupEntry.personId}, ${lineupEntry.teamOrdinal}, ${lineupEntry.position}
    `);
            yield* db
                .delete(attendance)
                .where(and(inArray(attendance.sessionId, [...sessionIds]), ne(attendance.source, RecordSourceEnum.MANUAL)));
            yield* db.execute(sql`
        insert into ${attendance} (session_id, person_id, outcome, source)
        select distinct ${lineupEntry.sessionId}, ${lineupEntry.personId}, 'attended'::scheduling.attendance_outcome,
            (case when ${session.source} = 'import' then 'import' else 'bot' end)::identity.record_source
        from ${lineupEntry}
        join ${session} on ${session.id} = ${lineupEntry.sessionId}
        where ${players} and ${session.status} <> 'cancelled'
        on conflict do nothing
    `);
        });

        return { alignGuests, sync };
    })
}) {
    static readonly layer = Layer.effect(RosterService, RosterService.make);
}
