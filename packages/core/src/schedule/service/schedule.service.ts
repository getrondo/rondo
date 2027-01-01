import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { RecordSourceEnum, SessionStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import {
    DbService,
    attendance,
    lineupEntry,
    session,
    sessionChange,
    signup,
    team,
    teamMember,
    AttendanceOutcomeEnum,
    GamePostKindEnum
} from '@rondo/db';
import { and, eq, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { PublishClaimService } from '../../lineup/service/publish-claim.service.ts';
import { SquadService } from '../../lineup/service/squad.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { GameRulesService } from '../../session/service/game-rules.service.ts';
import { changedCapacity } from '../../session/util/changed-capacity.util.ts';
import { gameTimes } from '../../session/util/game-times.util.ts';
import { SeatService } from '../../signup/service/seat.service.ts';
import { VenueService } from '../../venue/service/venue.service.ts';

import type { SessionPatchInterface } from '../../session/interface/session-patch.interface.ts';
import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';

const isOver = (now: Date) =>
    and(
        inArray(session.status, [SessionStatusEnum.OPEN, SessionStatusEnum.FULL, SessionStatusEnum.LOCKED]),
        or(
            lte(session.endsAt, now),
            and(isNull(session.endsAt), lt(session.startsAt, sql`${now.toISOString()}::timestamptz - interval '2 hours'`))
        )
    );

const requireChangeable = (game: SessionViewInterface, patch: SessionPatchInterface) => {
    if (game.status === SessionStatusEnum.CANCELLED || game.status === SessionStatusEnum.MOVED) {
        return ActionFailedError.make({ failure: { code: 'game_over' } });
    }

    const isSeen =
        !isDefined(patch.seen) ||
        (patch.seen.capacityMin === game.capacityMin &&
            patch.seen.capacityMax === game.capacityMax &&
            (!isDefined(patch.seen.customCapacity) || patch.seen.customCapacity === game.customCapacity));

    return isSeen ? Effect.void : ActionFailedError.make({ failure: { code: 'preview_changed' } });
};

export class ScheduleService extends Context.Service<ScheduleService>()('@rondo/core/ScheduleService', {
    make: Effect.gen(function* () {
        const squadService = yield* SquadService;
        const publishClaimService = yield* PublishClaimService;
        const seatService = yield* SeatService;
        const venues = yield* VenueService;
        const db = yield* DbService;
        const gamePostService = yield* GamePostService;
        const auditService = yield* AuditService;
        const rules = yield* GameRulesService;

        const update = Effect.fn('ScheduleService.update')(function* ({
            before,
            patch,
            timezone,
            actorPersonId
        }: {
            readonly before: SessionViewInterface;
            readonly patch: SessionPatchInterface;
            readonly timezone: string;
            readonly actorPersonId: typeof sessionChange.$inferSelect.actorPersonId;
        }) {
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const [current] = yield* db
                        .select({
                            startsAt: session.startsAt,
                            endsAt: session.endsAt,
                            status: session.status,
                            customCapacity: session.customCapacity,
                            capacityMin: session.capacityMin,
                            capacityMax: session.capacityMax
                        })
                        .from(session)
                        .where(eq(session.id, before.id))
                        .for('update');
                    const lockedGame = { ...before, ...current };
                    yield* requireChangeable(lockedGame, patch);
                    const venueId = isDefined(patch.newVenueName)
                        ? yield* venues.placeOfName(before.communityId, patch.newVenueName, actorPersonId)
                        : patch.venueId;
                    const changed = isDefined(patch.capacityMin) || 'capacityMax' in patch;
                    const capacity = changedCapacity(lockedGame, patch);
                    if (isDefined(patch.seen?.occupied) && patch.seen.occupied !== (yield* seatService.taken(before.id))) {
                        return yield* ActionFailedError.make({ failure: { code: 'preview_changed' } });
                    }
                    yield* db
                        .update(session)
                        .set({
                            ...gameTimes.change(lockedGame, patch, timezone),
                            venueId,
                            ...(changed ? capacity : {}),
                            ...(changed && (patch.customCapacity === true || !isDefined(patch.fieldsPlanned))
                                ? { customCapacity: true }
                                : {}),
                            fieldsPlanned: patch.fieldsPlanned
                        })
                        .where(eq(session.id, before.id));
                    const shortened = isDefined(patch.duration)
                        ? yield* rules.shortenMatches(before.id, patch.duration, actorPersonId)
                        : null;
                    const promoted =
                        changed && lockedGame.status !== SessionStatusEnum.PLAYED
                            ? yield* seatService.fill(before.id, capacity.capacityMax)
                            : yield* gamePostService.markStale(before.id, GamePostKindEnum.LIST).pipe(Effect.as([]));
                    // Recheck the queue under the session lock, rolling back any different promotions
                    const expected = patch.promotion?.players ?? [];
                    if (
                        changed &&
                        isDefined(patch.seen) &&
                        (promoted.length !== expected.length ||
                            promoted.some(
                                (player, index) =>
                                    player.personId !== expected[index]?.personId || player.displayName !== expected[index].displayName
                            ))
                    ) {
                        return yield* ActionFailedError.make({ failure: { code: 'preview_changed' } });
                    }
                    const { promotion: _promotion, ...auditPatch } = patch;
                    yield* db.insert(sessionChange).values({ sessionId: before.id, actorPersonId, diff: { before, patch: auditPatch } });
                    yield* auditService.record({
                        communityId: before.communityId,
                        actorPersonId,
                        action: 'session.update',
                        entityType: 'session',
                        entityId: before.id,
                        diff: auditPatch
                    });
                    return { promoted, shortened };
                })
            );
        });

        const playersOf = Effect.fn('ScheduleService.playersOf')(function* (sessionId: SessionViewInterface['id']) {
            const lineup = yield* db
                .select({ personId: lineupEntry.personId })
                .from(lineupEntry)
                .where(and(eq(lineupEntry.sessionId, sessionId), ne(lineupEntry.teamOrdinal, 0)));
            const teams = yield* db
                .select({ personId: teamMember.personId })
                .from(teamMember)
                .innerJoin(team, eq(team.id, teamMember.teamId))
                .where(and(eq(teamMember.sessionId, sessionId), isNotNull(team.publishedAt)));
            const signups = yield* db
                .select({ personId: signup.personId, isGuest: signup.isGuest, status: signup.status })
                .from(signup)
                .where(eq(signup.sessionId, sessionId));
            const excluded = new Set([
                ...signups.filter(row => row.isGuest).map(row => row.personId),
                ...(yield* squadService.outAfter(sessionId))
            ]);
            const signed = signups.filter(row => row.status === SignupStatusEnum.IN);
            const deciding = [teams, lineup].find(rows => isNotEmptyArray(rows)) ?? signed;
            const players = [
                ...new Set(deciding.flatMap(({ personId }) => (isDefined(personId) && !excluded.has(personId) ? [personId] : [])))
            ];

            return { players, excluded: [...excluded] };
        });

        const finishSession = Effect.fn('ScheduleService.finishSession')(function* (sessionId: SessionViewInterface['id'], now: Date) {
            const locked = yield* db
                .select({ id: session.id })
                .from(session)
                .where(and(eq(session.id, sessionId), isOver(now)))
                .for('update');

            if (!isNotEmptyArray(locked) || (yield* publishClaimService.isPublishing(sessionId))) {
                return false;
            }

            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, sessionId));
            const { players, excluded } = yield* playersOf(sessionId);

            // Automatic attendance of guests and of who left after the squad goes, what an admin marked stays
            if (isNotEmptyArray(excluded)) {
                yield* db
                    .delete(attendance)
                    .where(
                        and(
                            eq(attendance.sessionId, sessionId),
                            ne(attendance.source, RecordSourceEnum.MANUAL),
                            inArray(attendance.personId, excluded)
                        )
                    );
            }

            if (isNotEmptyArray(players)) {
                yield* db
                    .insert(attendance)
                    .values(
                        players.map(personId => ({
                            sessionId,
                            personId,
                            outcome: AttendanceOutcomeEnum.ATTENDED,
                            source: RecordSourceEnum.BOT
                        }))
                    )
                    .onConflictDoNothing();
            }

            return true;
        });

        const finishPast = Effect.fn('ScheduleService.finishPast')(function* (now: Date) {
            const over = yield* db.select({ id: session.id, communityId: session.communityId }).from(session).where(isOver(now));
            const finished: (boolean | null)[] = [];

            for (const { id, communityId } of over) {
                const result = yield* db
                    .withCommunityLock({ id: communityId }, finishSession(id, now))
                    .pipe(
                        Effect.catchCause(cause =>
                            Effect.logError('session_finish_failed', causeCodes(cause), { sessionId: id }).pipe(Effect.as(null))
                        )
                    );
                finished.push(result);
            }

            return {
                finished: finished.filter(outcome => outcome === true).length,
                failed: finished.filter(outcome => !isDefined(outcome)).length
            };
        });

        return { update, finishPast };
    })
}) {
    static readonly layer = Layer.effect(ScheduleService, ScheduleService.make);
}
