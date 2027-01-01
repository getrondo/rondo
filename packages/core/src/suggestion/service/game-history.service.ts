import { type CommunityIdType, SessionStatusEnum, SportEnum, type VenueKindEnum } from '@rondo/contracts';
import {
    session,
    DbService,
    activity,
    community,
    messageRef,
    venue,
    pendingAction,
    PendingActionStatusEnum,
    VenueStatusEnum
} from '@rondo/db';
import { sql, and, desc, eq, gte, inArray, asc, notInArray, isNotNull, or } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { closedStatuses } from '../../session/constant/closed-statuses.constant.ts';
import { localTimeOf } from '../../session/util/local-time-of.util.ts';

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
                    chatIds: sql<
                        string[]
                    >`array(select ${messageRef.chatId}::text from ${messageRef} where ${messageRef.entityId} = ${session.id} and ${messageRef.purpose} = 'poll' order by ${messageRef.createdAt}, ${messageRef.messageId}) || ${importedChatIds}`
                })
                .from(session)
                .innerJoin(activity, eq(activity.id, session.activityId))
                .innerJoin(community, eq(community.id, session.communityId))
                .innerJoin(venue, eq(venue.id, session.venueId))
                .where(
                    and(
                        eq(session.communityId, communityId),
                        eq(activity.sport, SportEnum.FOOTBALL),
                        gte(session.localDate, since),
                        inArray(venue.kind, [...kinds])
                    )
                )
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

        const planned = Effect.fn('GameHistoryService.planned')(function* (communityId: CommunityIdType, from: string) {
            const rows = yield* db
                .select({
                    sessionId: session.id,
                    localDate: session.localDate,
                    hasPoll: sql<boolean>`exists (select 1 from ${messageRef} where ${messageRef.entityId} = ${session.id} and ${messageRef.purpose} = 'poll')
                or exists (select 1 from comms.imported_poll poll where poll.session_id = ${session.id} and poll.kind = 'participation')`
                })
                .from(session)
                .innerJoin(activity, eq(activity.id, session.activityId))
                .where(
                    and(
                        eq(session.communityId, communityId),
                        eq(activity.sport, SportEnum.FOOTBALL),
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

        return { football, planned, venueChoices, lastPollChatOf, createdBy };
    })
}) {
    static readonly layer = Layer.effect(GameHistoryService, GameHistoryService.make);
}
