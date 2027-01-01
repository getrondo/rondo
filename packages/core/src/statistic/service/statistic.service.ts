import { isDefined } from '@rnw-community/shared';
import { type CommunityIdType, type PersonIdType, SessionStatusEnum } from '@rondo/contracts';
import { attendance, person, session, type DatabaseType, DbService, venue, lineupEntry, personAlias } from '@rondo/db';
import { eq, max, count, between, and, sql, desc, inArray, isNull, countDistinct } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { playedOutcomes } from '../constant/played-outcomes.constant.ts';

import { ParticipationService } from './participation.service.ts';

import type { DateRangeInterface } from '../interface/date-range.interface.ts';

const playedGames = (db: DatabaseType) =>
    db
        .select({ personId: person.id, name: person.displayName, games: count(), lastPlayed: max(session.localDate) })
        .from(attendance)
        .innerJoin(session, eq(session.id, attendance.sessionId))
        .innerJoin(person, eq(person.id, attendance.personId));

export class StatisticService extends Context.Service<StatisticService>()('@rondo/core/StatisticService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const participationService = yield* ParticipationService;

        const coverage = Effect.fn('StatisticService.coverage')(function* (communityId: CommunityIdType, range?: DateRangeInterface) {
            const [row] = yield* db
                .select({
                    playedGames: count(),
                    gamesWithSquad: sql<number>`count(*) filter (where exists (select 1 from play.lineup_entry known where known.session_id = scheduling.session.id and known.team_ordinal > 0) or exists (select 1 from play.team_member known where known.session_id = scheduling.session.id))::int`,
                    gamesWithPoll: sql<number>`count(*) filter (where exists (select 1 from comms.imported_poll poll where poll.session_id = scheduling.session.id and poll.kind = 'participation') or exists (select 1 from comms.telegram_poll poll where poll.session_id = scheduling.session.id))::int`
                })
                .from(session)
                .where(
                    and(
                        eq(session.communityId, communityId),
                        eq(session.status, SessionStatusEnum.PLAYED),
                        ...(isDefined(range) ? [between(session.localDate, range.from, range.to)] : [])
                    )
                );

            return row ?? { playedGames: 0, gamesWithSquad: 0, gamesWithPoll: 0 };
        });

        const inactivePlayers = Effect.fn('StatisticService.inactivePlayers')(function* (
            communityId: CommunityIdType,
            input: { readonly notSince: string; readonly minGames: number; readonly limit: number }
        ) {
            const lastPlayed = max(session.localDate);

            return yield* playedGames(db)
                .where(
                    and(
                        eq(session.communityId, communityId),
                        inArray(attendance.outcome, playedOutcomes),
                        eq(session.status, SessionStatusEnum.PLAYED)
                    )
                )
                .groupBy(person.id, person.displayName)
                .having(and(sql`${count()} >= ${input.minGames}`, sql`${lastPlayed} < ${input.notSince}`))
                .orderBy(desc(count()))
                .limit(input.limit);
        });

        const venueUsage = Effect.fn('StatisticService.venueUsage')(function* (communityId: CommunityIdType, range: DateRangeInterface) {
            return yield* db
                .select({
                    venue: sql<string>`coalesce(${venue.name}, '—')`,
                    sessions: count(),
                    played: sql<number>`count(*) filter (where ${session.status} = 'played')::int`,
                    cancelled: sql<number>`count(*) filter (where ${session.status} = 'cancelled')::int`
                })
                .from(session)
                .leftJoin(venue, eq(venue.id, session.venueId))
                .where(and(eq(session.communityId, communityId), between(session.localDate, range.from, range.to)))
                .groupBy(venue.name)
                .orderBy(desc(count()));
        });

        const summary = Effect.fn('StatisticService.summary')(function* (communityId: CommunityIdType, range: DateRangeInterface) {
            const [sessions] = yield* db
                .select({
                    sessions: count(),
                    played: sql<number>`count(*) filter (where ${session.status} = 'played')::int`,
                    cancelled: sql<number>`count(*) filter (where ${session.status} = 'cancelled')::int`
                })
                .from(session)
                .where(and(eq(session.communityId, communityId), between(session.localDate, range.from, range.to)));
            const [players] = yield* db
                .select({ distinctPlayers: countDistinct(attendance.personId), appearances: count() })
                .from(attendance)
                .innerJoin(session, eq(session.id, attendance.sessionId))
                .where(
                    and(
                        eq(session.communityId, communityId),
                        between(session.localDate, range.from, range.to),
                        inArray(attendance.outcome, playedOutcomes),
                        eq(session.status, SessionStatusEnum.PLAYED)
                    )
                );

            const [entries] = yield* db
                .select({ unidentifiedAppearances: count() })
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .where(
                    and(
                        eq(session.communityId, communityId),
                        between(session.localDate, range.from, range.to),
                        eq(session.status, SessionStatusEnum.PLAYED),
                        eq(lineupEntry.isGuest, false),
                        isNull(lineupEntry.personId)
                    )
                );

            return { ...sessions, ...players, ...entries };
        });

        const playerHistory = Effect.fn('StatisticService.playerHistory')(function* (communityId: CommunityIdType, personId: PersonIdType) {
            const [known] = yield* db.select({ name: person.displayName }).from(person).where(eq(person.id, personId));
            const aliases = yield* db
                .select({ alias: personAlias.alias, occurrences: personAlias.occurrences })
                .from(personAlias)
                .where(and(eq(personAlias.communityId, communityId), eq(personAlias.personId, personId)))
                .orderBy(desc(personAlias.occurrences));
            const statistics = yield* participationService.statistics(communityId, personId);

            return { name: known?.name ?? null, aliases, ...statistics };
        });

        return { coverage, inactivePlayers, venueUsage, summary, playerHistory };
    })
}) {
    static readonly layer = Layer.effect(StatisticService, StatisticService.make);
}
