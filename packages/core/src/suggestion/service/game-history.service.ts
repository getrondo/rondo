import { isDefined } from '@rnw-community/shared';
import { type CommunityIdType, SessionStatusEnum, VenueKindEnum } from '@rondo/contracts';
import {
    session,
    gameOffer,
    sentPoll,
    telegramPoll,
    importedPoll,
    ImportedPollKindEnum,
    DbService,
    activity,
    community,
    messageRef,
    venue,
    pendingAction,
    PendingActionStatusEnum,
    VenueStatusEnum
} from '@rondo/db';
import { sql, or, isNotNull, and, desc, eq, gte, inArray, asc, notInArray, lt, lte } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { closedStatuses } from '../../session/constant/closed-statuses.constant.ts';
import { footballSession } from '../../session/constant/football-session.constant.ts';
import { localTimeOf } from '../../session/util/local-time-of.util.ts';
import { heldStatuses } from '../constant/held-statuses.constant.ts';
import { patternDays } from '../constant/pattern-days.constant.ts';
import { dueGames } from '../util/due-games.util.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';
import type { PlannedGameInterface } from '../interface/planned-game.interface.ts';

const historyLimit = 600;

const importedChatIds = sql`array(
    select poll.chat_id::text from (
        select distinct ref.chat_id is not null as is_other, coalesce(ref.chat_id, (
            select chat.chat_id from org.telegram_chat chat
            where chat.community_id = ref.community_id and chat.purpose = 'main' order by chat.created_at, chat.chat_id limit 1
        )) as chat_id
        from ingest.extraction found join ingest.source_ref ref on ref.id = found.source_ref_id and ref.kind = 'poll'
        where found.entity_type = 'scheduling.session' and found.entity_id = ${session.id}
    ) poll where poll.chat_id is not null order by poll.is_other, poll.chat_id
)`;

const pollChats = sql<string[]>`array(select ${messageRef.chatId}::text from ${messageRef}
    where ${messageRef.entityType} = 'session' and ${messageRef.entityId} = ${session.id}
    and ${messageRef.purpose} = 'poll' order by ${messageRef.createdAt}, ${messageRef.messageId}) || ${importedChatIds}`;

// Source references survive imports without voter snapshots. Use the scheduled time to avoid learning
// delays from the hourly job or the admin’s tap, while still learning from earlier manual posts
const firstPosted = sql<Date>`least(
    (select min(${telegramPoll.createdAt}) from ${telegramPoll} where ${telegramPoll.sessionId}=${session.id}
        and ${sentPoll} and ${telegramPoll.chatId}<0 and ${telegramPoll.createdAt}>'epoch'),
    (select min(${importedPoll.postedAt}) from ${importedPoll} where ${importedPoll.sessionId}=${session.id}
        and ${importedPoll.kind}=${ImportedPollKindEnum.PARTICIPATION} and ${importedPoll.postedAt}>'epoch'),
    (select min(ref.sent_at) from ingest.extraction found join ingest.source_ref ref on ref.id=found.source_ref_id
        where found.entity_type='scheduling.session' and found.entity_id=${session.id} and ref.kind='poll' and ref.sent_at>'epoch'),
    ${gameOffer.dueAt}
)`.mapWith(telegramPoll.createdAt);

export class GameHistoryService extends Context.Service<GameHistoryService>()('@rondo/core/GameHistoryService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const football = Effect.fn('GameHistoryService.football')(function* (
            communityId: CommunityIdType,
            since: string,
            kinds: readonly VenueKindEnum[]
        ) {
            const rows = yield* db
                .select({
                    localDate: session.localDate,
                    startsAt: session.startsAt,
                    timezone: community.timezone,
                    venueId: session.venueId,
                    fieldsPlanned: session.fieldsPlanned,
                    capacityMin: session.capacityMin,
                    capacityMax: session.capacityMax,
                    status: session.status,
                    chatIds: pollChats
                })
                .from(session)
                .innerJoin(activity, footballSession)
                .innerJoin(community, eq(community.id, session.communityId))
                .innerJoin(venue, eq(venue.id, session.venueId))
                .where(and(eq(session.communityId, communityId), gte(session.localDate, since), inArray(venue.kind, [...kinds])))
                .orderBy(desc(session.startsAt))
                .limit(historyLimit);

            return rows.map((row): PastGameInterface => ({
                localDate: row.localDate,
                localTime: localTimeOf(row.startsAt, row.timezone),
                venueId: row.venueId,
                fieldsPlanned: row.fieldsPlanned,
                capacityMin: row.capacityMin,
                capacityMax: row.capacityMax,
                status: row.status,
                chatIds: [...new Set(row.chatIds)]
            }));
        });

        const dueOffers = Effect.fn('GameHistoryService.dueOffers')(function* (now: Date) {
            const rows = yield* db
                .select({
                    communityId: community.id,
                    timezone: community.timezone,
                    localDate: session.localDate,
                    startsAt: session.startsAt,
                    venueId: session.venueId,
                    fieldsPlanned: session.fieldsPlanned,
                    capacityMax: session.capacityMax,
                    status: session.status,
                    chatIds: pollChats,
                    postedAt: firstPosted
                })
                .from(community)
                .innerJoin(session, eq(session.communityId, community.id))
                .innerJoin(activity, footballSession)
                .innerJoin(venue, eq(session.venueId, venue.id))
                .leftJoin(gameOffer, eq(gameOffer.sessionId, session.id))
                .where(
                    and(
                        lte(community.liveSince, now),
                        eq(venue.kind, VenueKindEnum.TRAINING),
                        eq(venue.status, VenueStatusEnum.ACTIVE),
                        inArray(session.status, [...heldStatuses]),
                        lt(session.startsAt, now),
                        gte(session.startsAt, addMillis(now, -(patternDays + 1) * 86_400_000))
                    )
                );

            const byCommunity = new Map<CommunityIdType, typeof rows>();
            for (const row of rows) {
                const games = byCommunity.get(row.communityId) ?? [];
                games.push(row);
                byCommunity.set(row.communityId, games);
            }
            return [...byCommunity].flatMap(([communityId, games]) => {
                const [first] = games;
                if (!isDefined(first)) {
                    return [];
                }
                const history = games
                    .filter(game => isDefined(game.postedAt) && game.postedAt < game.startsAt)
                    .map(game => ({
                        ...game,
                        chatIds: [...new Set(game.chatIds)],
                        localTime: localTimeOf(game.startsAt, game.timezone),
                        lead: game.startsAt.getTime() - game.postedAt.getTime()
                    }));
                return dueGames(history, now, first.timezone).map(game => ({ ...game, communityId, timezone: first.timezone }));
            });
        });

        const planned = Effect.fn('GameHistoryService.planned')(function* (communityId: CommunityIdType, from: string) {
            const rows = yield* db
                .select({
                    sessionId: session.id,
                    localDate: session.localDate,
                    hasPoll: sql<boolean>`exists (select 1 from ${messageRef} where ${messageRef.entityId} = ${session.id} and ${messageRef.purpose} = 'poll')
                or exists (select 1 from ${telegramPoll} where ${telegramPoll.sessionId} = ${session.id} and ${telegramPoll.messageId} = 0)
                or exists (select 1 from comms.imported_poll poll where poll.session_id = ${session.id} and poll.kind = 'participation')`
                })
                .from(session)
                .innerJoin(activity, footballSession)
                .where(
                    and(
                        eq(session.communityId, communityId),
                        gte(session.localDate, from),
                        notInArray(session.status, [...closedStatuses, SessionStatusEnum.DRAFT])
                    )
                )
                .orderBy(asc(session.startsAt));

            return rows.map((row): PlannedGameInterface => row);
        });

        const venueChoices = Effect.fn('GameHistoryService.venueChoices')(function* (
            communityId: CommunityIdType,
            kinds: readonly VenueKindEnum[]
        ) {
            return yield* db
                .select({
                    id: venue.id,
                    name: venue.name,
                    label: sql<string>`coalesce(${venue.shortName}, ${venue.name})`,
                    located: sql<boolean>`${or(isNotNull(venue.address), isNotNull(venue.lat), isNotNull(venue.mapUrl))}`
                })
                .from(venue)
                .where(and(eq(venue.communityId, communityId), eq(venue.status, VenueStatusEnum.ACTIVE), inArray(venue.kind, [...kinds])))
                .orderBy(asc(venue.name));
        });

        const lastPollChatOf = Effect.fn('GameHistoryService.lastPollChatOf')(function* (tgUserId: bigint) {
            const [row] = yield* db
                .select({ chatId: sql<string | null>`${pendingAction.payload} ->> 'chatId'` })
                .from(pendingAction)
                .where(
                    and(
                        eq(pendingAction.requestedByTgUserId, tgUserId),
                        inArray(pendingAction.kind, ['create_session', 'announce_session']),
                        eq(pendingAction.status, PendingActionStatusEnum.CONFIRMED)
                    )
                )
                .orderBy(desc(pendingAction.decidedAt))
                .limit(1);

            return row?.chatId ?? null;
        });

        const createdBy = Effect.fn('GameHistoryService.createdBy')(function* (tgUserId: bigint) {
            const [row] = yield* db
                .select({ count: sql<number>`count(*)::int` })
                .from(pendingAction)
                .where(
                    and(
                        eq(pendingAction.requestedByTgUserId, tgUserId),
                        eq(pendingAction.kind, 'create_session'),
                        eq(pendingAction.status, PendingActionStatusEnum.CONFIRMED)
                    )
                );

            return row?.count ?? 0;
        });

        return { football, dueOffers, planned, venueChoices, lastPollChatOf, createdBy };
    })
}) {
    static readonly layer = Layer.effect(GameHistoryService, GameHistoryService.make);
}
