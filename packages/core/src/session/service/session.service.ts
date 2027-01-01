import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    RecordSourceEnum,
    SessionStatusEnum,
    SportEnum,
    type VenueIdType,
    type SessionIdType,
    type CommunityIdType,
    type PersonIdType,
    type CancelReasonEnum
} from '@rondo/contracts';
import {
    community,
    session,
    venue,
    activity,
    requireStored,
    DbService,
    sessionChange,
    attendance,
    gameOffer,
    GamePostKindEnum,
    type DatabaseType
} from '@rondo/db';
import { eq, asc, between, and, ne, isNull, notInArray, isNotNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { closedStatuses } from '../constant/closed-statuses.constant.ts';
import { gameDurationMinutes } from '../constant/game-duration-minutes.constant.ts';
import { gameTimes } from '../util/game-times.util.ts';
import { instantOf } from '../util/instant-of.util.ts';
import { localTimeOf } from '../util/local-time-of.util.ts';
import { untouchedSession } from '../util/untouched-session.util.ts';

import { GameRulesService } from './game-rules.service.ts';

import type { CreateSessionInputInterface } from '../interface/create-session-input.interface.ts';
import type { SessionViewInterface } from '../interface/session-view.interface.ts';

const selection = {
    id: session.id,
    communityId: session.communityId,
    sport: activity.sport,
    localDate: session.localDate,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    customCapacity: session.customCapacity,
    status: session.status,
    venueId: session.venueId,
    venueName: venue.name,
    venueShortName: venue.shortName,
    venueStation: venue.station,
    venueAddress: venue.address,
    venueLat: venue.lat,
    venueLng: venue.lng,
    venueMapUrl: venue.mapUrl,
    fieldsPlanned: session.fieldsPlanned,
    capacityMin: session.capacityMin,
    capacityMax: session.capacityMax,
    gkSlots: session.gkSlots,
    title: session.title,
    cancelReason: session.cancelReason,
    timezone: community.timezone
};

type SessionRow = { readonly timezone: string } & Omit<SessionViewInterface, 'localTime' | 'endTime'>;

const toView = ({ timezone, ...row }: SessionRow): SessionViewInterface => ({
    ...row,
    localTime: localTimeOf(row.startsAt, timezone),
    endTime: localTimeOf(gameTimes.endsAt(row), timezone)
});

const baseQuery = (db: DatabaseType) =>
    db
        .select(selection)
        .from(session)
        .innerJoin(community, eq(community.id, session.communityId))
        .innerJoin(activity, eq(activity.id, session.activityId))
        .leftJoin(venue, eq(venue.id, session.venueId));

export class SessionService extends Context.Service<SessionService>()('@rondo/core/SessionService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const auditService = yield* AuditService;
        const gamePostService = yield* GamePostService;
        const rules = yield* GameRulesService;

        const get = Effect.fn('SessionService.get')(function* (sessionId: SessionIdType) {
            const [row] = yield* baseQuery(db).where(eq(session.id, sessionId));

            return Option.fromNullishOr(row).pipe(Option.map(found => toView(found)));
        });

        const findInCommunity = Effect.fn('SessionService.findInCommunity')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType
        ) {
            return yield* get(sessionId).pipe(Effect.map(Option.filter(target => target.communityId === communityId)));
        });

        const require = Effect.fn('SessionService.require')(function* (communityId: CommunityIdType, sessionId: SessionIdType) {
            const found = yield* findInCommunity(communityId, sessionId);

            return Option.isSome(found) ? found.value : yield* ActionFailedError.make({ failure: { code: 'session_not_found' } });
        });

        const requireActivityId = Effect.fn('SessionService.requireActivityId')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType
        ) {
            const [row] = yield* db
                .select({ activityId: session.activityId })
                .from(session)
                .where(and(eq(session.id, sessionId), eq(session.communityId, communityId)));

            return isDefined(row) ? row.activityId : yield* ActionFailedError.make({ failure: { code: 'session_not_found' } });
        });

        const list = Effect.fn('SessionService.list')(function* (
            communityId: CommunityIdType,
            range: { readonly from: string; readonly to: string }
        ) {
            const rows = yield* baseQuery(db)
                .where(and(eq(session.communityId, communityId), between(session.localDate, range.from, range.to)))
                .orderBy(asc(session.startsAt));

            return rows.map(row => toView(row));
        });

        const footballActivity = Effect.fn('SessionService.footballActivity')(function* (communityId: CommunityIdType) {
            yield* db.insert(activity).values({ communityId, sport: SportEnum.FOOTBALL, name: 'football' }).onConflictDoNothing();
            const [row] = yield* db
                .select({ id: activity.id })
                .from(activity)
                .where(and(eq(activity.communityId, communityId), eq(activity.sport, SportEnum.FOOTBALL)));

            return yield* requireStored(row?.id);
        });

        const findSameGame = Effect.fn('SessionService.findSameGame')(function* (input: {
            readonly communityId: CommunityIdType;
            readonly timezone: string;
            readonly localDate: string;
            readonly localTime: string;
            readonly venueId: VenueIdType | null;
            readonly offered?: boolean | undefined;
        }) {
            const activityId = yield* footballActivity(input.communityId);
            const sameVenue = isDefined(input.venueId) ? eq(session.venueId, input.venueId) : isNull(session.venueId);
            const [found] = yield* db
                .select({ id: session.id })
                .from(session)
                .where(
                    and(
                        eq(session.communityId, input.communityId),
                        eq(session.activityId, activityId),
                        eq(session.localDate, input.localDate),
                        ...(input.offered === true
                            ? []
                            : [
                                  eq(session.startsAt, instantOf(input.localDate, input.localTime, input.timezone)),
                                  sameVenue,
                                  ne(session.status, SessionStatusEnum.CANCELLED)
                              ])
                    )
                )
                .limit(1);

            return Option.fromNullishOr(found?.id);
        });

        const create = Effect.fn('SessionService.create')(
            function* (input: CreateSessionInputInterface) {
                const activityId = yield* footballActivity(input.communityId);
                const fieldsPlanned = input.fieldsPlanned ?? null;
                const [row] = yield* db
                    .insert(session)
                    .values({
                        communityId: input.communityId,
                        activityId,
                        venueId: input.venueId,
                        ...gameTimes.create({ ...input, duration: input.settings?.duration ?? gameDurationMinutes }),
                        customCapacity: input.customCapacity,
                        status: SessionStatusEnum.OPEN,
                        capacityMin: input.capacityMin,
                        capacityMax: input.capacityMax,
                        fieldsPlanned,
                        title: input.title,
                        source: RecordSourceEnum.BOT
                    })
                    .returning({ id: session.id, startsAt: session.startsAt });
                const sessionId = yield* requireStored(row?.id);
                if (isDefined(row)) {
                    yield* db
                        .update(gameOffer)
                        .set({ sessionId })
                        .where(
                            and(
                                eq(gameOffer.communityId, input.communityId),
                                eq(gameOffer.startsAt, row.startsAt),
                                isNull(gameOffer.sessionId)
                            )
                        );
                }
                yield* rules.setRules({
                    game: { id: sessionId, communityId: input.communityId, fieldsPlanned },
                    teamCount: null,
                    patch: input.settings ?? {},
                    actorPersonId: input.actorPersonId
                });
                yield* auditService.record({
                    communityId: input.communityId,
                    actorPersonId: input.actorPersonId,
                    action: 'session.create',
                    entityType: 'session',
                    entityId: sessionId,
                    diff: input
                });

                return sessionId;
            },
            work => db.transaction(() => work)
        );

        const undoCreation = (sessionId: SessionIdType, version: string) => db.delete(session).where(untouchedSession(sessionId, version));

        const cancel = Effect.fn('SessionService.cancel')(function* (
            target: SessionViewInterface,
            reason: CancelReasonEnum,
            actorPersonId: PersonIdType | null
        ) {
            yield* db.transaction(() =>
                Effect.gen(function* () {
                    const cancelled = yield* db
                        .update(session)
                        .set({ status: SessionStatusEnum.CANCELLED, cancelReason: reason })
                        .where(and(eq(session.id, target.id), notInArray(session.status, [...closedStatuses])))
                        .returning({ id: session.id });

                    if (!isNotEmptyArray(cancelled)) {
                        return yield* ActionFailedError.make({ failure: { code: 'game_over' } });
                    }

                    yield* gamePostService.markStale(target.id, GamePostKindEnum.LIST);
                    yield* db.delete(attendance).where(eq(attendance.sessionId, target.id));
                    yield* db
                        .insert(sessionChange)
                        .values({ sessionId: target.id, actorPersonId, diff: { status: SessionStatusEnum.CANCELLED, reason } });

                    return yield* auditService.record({
                        communityId: target.communityId,
                        actorPersonId,
                        action: 'session.cancel',
                        entityType: 'session',
                        entityId: target.id,
                        diff: { reason }
                    });
                })
            );
        });

        const toReview = Effect.fn('SessionService.toReview')(function* (communityId: CommunityIdType) {
            return yield* db
                .select({ sessionId: session.id, localDate: session.localDate, reviewReason: session.reviewReason })
                .from(session)
                .where(and(eq(session.communityId, communityId), isNotNull(session.reviewReason)))
                .orderBy(asc(session.localDate));
        });

        return {
            get,
            findInCommunity,
            require,
            requireActivityId,
            list,
            footballActivity,
            findSameGame,
            create,
            undoCreation,
            cancel,
            toReview
        };
    })
}) {
    static readonly layer = Layer.effect(SessionService, SessionService.make);
}
