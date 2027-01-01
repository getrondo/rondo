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
import { and, eq, inArray, isNotNull, lt, ne } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Predicate from 'effect/Predicate';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { PublishClaimService } from '../../lineup/service/publish-claim.service.ts';
import { SquadService } from '../../lineup/service/squad.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { changedCapacity } from '../../session/util/changed-capacity.util.ts';
import { gameTimes } from '../../session/util/game-times.util.ts';
import { isClosed } from '../../session/util/is-closed.util.ts';
import { SeatService } from '../../signup/service/seat.service.ts';

import type { SessionPatchInterface } from '../../session/interface/session-patch.interface.ts';
import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';

const isOver = (startedBefore: Date) =>
    and(
        inArray(session.status, [SessionStatusEnum.OPEN, SessionStatusEnum.FULL, SessionStatusEnum.LOCKED]),
        lt(session.startsAt, startedBefore)
    );

const requireChangeable = (game: SessionViewInterface, patch: SessionPatchInterface) => {
    if (game.status === SessionStatusEnum.CANCELLED || game.status === SessionStatusEnum.MOVED) {
        return ActionFailedError.make({ failure: { code: 'game_over' } });
    }

    const isSeen = !isDefined(patch.seen) || (patch.seen.capacityMin === game.capacityMin && patch.seen.capacityMax === game.capacityMax);

    return isSeen ? Effect.void : ActionFailedError.make({ failure: { code: 'preview_changed' } });
};

export class ScheduleService extends Context.Service<ScheduleService>()('@rondo/core/ScheduleService', {
    make: Effect.gen(function* () {
        const squadService = yield* SquadService;
        const publishClaimService = yield* PublishClaimService;
        const seatService = yield* SeatService;
        const db = yield* DbService;
        const gamePostService = yield* GamePostService;
        const auditService = yield* AuditService;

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
            yield* db.transaction(() =>
                Effect.gen(function* () {
                    const [current] = yield* db
                        .select({ status: session.status, capacityMin: session.capacityMin, capacityMax: session.capacityMax })
                        .from(session)
                        .where(eq(session.id, before.id))
                        .for('update');
                    yield* requireChangeable({ ...before, ...current }, patch);
                    const changed = isDefined(patch.capacityMin) || Predicate.isNotUndefined(patch.capacityMax);
                    const capacity = changedCapacity({ ...before, ...current }, patch);
                    const localDate = patch.localDate ?? before.localDate;
                    const localTime = patch.localTime ?? before.localTime;

                    yield* db
                        .update(session)
                        .set({
                            ...(isDefined(patch.localDate) || isDefined(patch.localTime) ? gameTimes(localDate, localTime, timezone) : {}),
                            ...(Predicate.isNotUndefined(patch.venueId) ? { venueId: patch.venueId } : {}),
                            ...(changed ? capacity : {}),
                            ...(Predicate.isNotUndefined(patch.fieldsPlanned) ? { fieldsPlanned: patch.fieldsPlanned } : {})
                        })
                        .where(eq(session.id, before.id));
                    if (changed && !isClosed(current?.status ?? before.status)) {
                        yield* seatService.fill(before.id, capacity.capacityMax);
                    } else {
                        yield* gamePostService.markStale(before.id, GamePostKindEnum.LIST);
                    }
                    yield* db.insert(sessionChange).values({ sessionId: before.id, actorPersonId, diff: { before, patch } });
                    yield* auditService.record({
                        communityId: before.communityId,
                        actorPersonId,
                        action: 'session.update',
                        entityType: 'session',
                        entityId: before.id,
                        diff: patch
                    });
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

        const finishSession = Effect.fn('ScheduleService.finishSession')(function* (
            sessionId: SessionViewInterface['id'],
            startedBefore: Date
        ) {
            const locked = yield* db
                .select({ id: session.id })
                .from(session)
                .where(and(eq(session.id, sessionId), isOver(startedBefore)))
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

        const finishPast = Effect.fn('ScheduleService.finishPast')(function* (startedBefore: Date) {
            const over = yield* db.select({ id: session.id, communityId: session.communityId }).from(session).where(isOver(startedBefore));
            const finished: (boolean | null)[] = [];

            for (const { id, communityId } of over) {
                const result = yield* db
                    .withCommunityLock({ id: communityId }, finishSession(id, startedBefore))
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
