import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { community, session, venue, activity, type DatabaseType, DbService, sessionChange, attendance } from '@rondo/db';
import { eq, asc, between, and, ne, isNull, notInArray, isNotNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { closedStatuses } from '../constant/closed-statuses.constant.ts';
import { gameDurationMinutes } from '../constant/game-duration-minutes.constant.ts';
import { instantOf } from '../util/instant-of.util.ts';
import { localTimeOf } from '../util/local-time-of.util.ts';

import type { CreateSessionInputInterface } from '../interface/create-session-input.interface.ts';
import type { SessionViewInterface } from '../interface/session-view.interface.ts';
import type { CancelReasonEnum } from '@rondo/contracts';

const selection = {
    id: session.id,
    communityId: session.communityId,
    sport: activity.sport,
    localDate: session.localDate,
    startsAt: session.startsAt,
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

type SessionRow = { readonly timezone: string } & Omit<SessionViewInterface, 'localTime'>;

const toView = ({ timezone, ...row }: SessionRow): SessionViewInterface => ({ ...row, localTime: localTimeOf(row.startsAt, timezone) });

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

        const get = Effect.fn('SessionService.get')(function* (sessionId: string) {
            const [row] = yield* baseQuery(db).where(eq(session.id, sessionId));

            return Option.fromNullishOr(row).pipe(Option.map(found => toView(found)));
        });

        const findInCommunity = Effect.fn('SessionService.findInCommunity')(function* (communityId: string, sessionId: string) {
            return yield* get(sessionId).pipe(Effect.map(Option.filter(target => target.communityId === communityId)));
        });

        const require = Effect.fn('SessionService.require')(function* (communityId: string, sessionId: string) {
            const found = yield* findInCommunity(communityId, sessionId);

            return Option.isSome(found) ? found.value : yield* ActionFailedError.make({ failure: { code: 'session_not_found' } });
        });

        const list = Effect.fn('SessionService.list')(function* (
            communityId: string,
            range: { readonly from: string; readonly to: string }
        ) {
            const rows = yield* baseQuery(db)
                .where(and(eq(session.communityId, communityId), between(session.localDate, range.from, range.to)))
                .orderBy(asc(session.startsAt));

            return rows.map(row => toView(row));
        });

        const footballActivity = Effect.fn('SessionService.footballActivity')(function* (communityId: string) {
            yield* db.insert(activity).values({ communityId, sport: 'football', name: 'football' }).onConflictDoNothing();
            const [row] = yield* db
                .select({ id: activity.id })
                .from(activity)
                .where(and(eq(activity.communityId, communityId), eq(activity.sport, 'football')));

            return row?.id ?? '';
        });

        const findSameGame = Effect.fn('SessionService.findSameGame')(function* (input: {
            readonly communityId: string;
            readonly timezone: string;
            readonly localDate: string;
            readonly localTime: string;
            readonly venueId: string | null;
        }) {
            const activityId = yield* footballActivity(input.communityId);
            const [found] = yield* db
                .select({ id: session.id })
                .from(session)
                .where(
                    and(
                        eq(session.communityId, input.communityId),
                        eq(session.activityId, activityId),
                        eq(session.localDate, input.localDate),
                        eq(session.startsAt, instantOf(input.localDate, input.localTime, input.timezone)),
                        isDefined(input.venueId) ? eq(session.venueId, input.venueId) : isNull(session.venueId),
                        ne(session.status, 'cancelled')
                    )
                )
                .limit(1);

            return Option.fromNullishOr(found?.id);
        });

        const create = Effect.fn('SessionService.create')(function* (input: CreateSessionInputInterface) {
            const activityId = yield* footballActivity(input.communityId);
            const startsAt = instantOf(input.localDate, input.localTime, input.timezone);
            const [row] = yield* db
                .insert(session)
                .values({
                    communityId: input.communityId,
                    activityId,
                    venueId: input.venueId,
                    localDate: input.localDate,
                    startsAt,
                    endsAt: addMillis(startsAt, gameDurationMinutes * 60_000),
                    status: 'open',
                    capacityMin: input.capacityMin,
                    capacityMax: input.capacityMax,
                    fieldsPlanned: input.fieldsPlanned,
                    title: input.title,
                    source: 'bot'
                })
                .returning({ id: session.id });
            const sessionId = row?.id ?? '';
            yield* auditService.record({
                communityId: input.communityId,
                actorPersonId: input.actorPersonId,
                action: 'session.create',
                entityType: 'session',
                entityId: sessionId,
                diff: input
            });

            return sessionId;
        });

        const cancel = Effect.fn('SessionService.cancel')(function* (
            target: SessionViewInterface,
            reason: `${CancelReasonEnum}`,
            actorPersonId: string | null
        ) {
            yield* db.transaction(() =>
                Effect.gen(function* () {
                    const cancelled = yield* db
                        .update(session)
                        .set({ status: 'cancelled', cancelReason: reason })
                        .where(and(eq(session.id, target.id), notInArray(session.status, [...closedStatuses])))
                        .returning({ id: session.id });

                    if (!isNotEmptyArray(cancelled)) {
                        return yield* ActionFailedError.make({ failure: { code: 'game_over' } });
                    }

                    yield* gamePostService.markStale(target.id, 'list');
                    yield* db.delete(attendance).where(eq(attendance.sessionId, target.id));
                    yield* db.insert(sessionChange).values({ sessionId: target.id, actorPersonId, diff: { status: 'cancelled', reason } });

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

        const toReview = Effect.fn('SessionService.toReview')(function* (communityId: string) {
            return yield* db
                .select({ sessionId: session.id, localDate: session.localDate, reviewReason: session.reviewReason })
                .from(session)
                .where(and(eq(session.communityId, communityId), isNotNull(session.reviewReason)))
                .orderBy(asc(session.localDate));
        });

        return { get, findInCommunity, require, list, footballActivity, findSameGame, create, cancel, toReview };
    })
}) {
    static readonly layer = Layer.effect(SessionService, SessionService.make);
}
