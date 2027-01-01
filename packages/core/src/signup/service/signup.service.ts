import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { type SessionIdType, SignupRoleEnum, type PersonIdType, RecordSourceEnum, SignupStatusEnum } from '@rondo/contracts';
import { requireStored, DbService, attendance, person, signup, signupEvent, AttendanceOutcomeEnum } from '@rondo/db';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { PublishClaimService } from '../../lineup/service/publish-claim.service.ts';
import { SquadService } from '../../lineup/service/squad.service.ts';
import { PersonService } from '../../person/service/person.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { signupVersion } from '../constant/signup-version.constant.ts';

import { SeatService } from './seat.service.ts';

import type { RosterChangeInterface } from '../interface/roster-change.interface.ts';

export class SignupService extends Context.Service<SignupService>()('@rondo/core/SignupService', {
    make: Effect.gen(function* () {
        const seatService = yield* SeatService;
        const publishClaim = yield* PublishClaimService;
        const sessionService = yield* SessionService;
        const db = yield* DbService;
        const squadService = yield* SquadService;
        const auditService = yield* AuditService;
        const gamePostService = yield* GamePostService;
        const personService = yield* PersonService;

        const lockedGame = Effect.fn('SignupService.lockedGame')(function* (change: RosterChangeInterface) {
            yield* sessionService.require(change.communityId, change.sessionId);
            const locked = yield* seatService.lockSession(change.sessionId);

            return Option.isSome(locked) ? locked.value : yield* ActionFailedError.make({ failure: { code: 'game_over' } });
        });

        const addGuests = Effect.fn('SignupService.addGuests')(function* (
            change: RosterChangeInterface,
            guest: {
                readonly hostPersonId: PersonIdType | null;
                readonly count: number;
                readonly name: string | null;
                readonly isOverLimit?: boolean;
            }
        ) {
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const game = yield* lockedGame(change);

                    if (isDefined(guest.hostPersonId)) {
                        yield* db.select({ id: person.id }).from(person).where(eq(person.id, guest.hostPersonId)).for('share');
                    }

                    const [host] = isDefined(guest.hostPersonId)
                        ? yield* db
                              .select({ displayName: person.displayName })
                              .from(signup)
                              .innerJoin(person, eq(person.id, signup.personId))
                              .where(
                                  and(
                                      eq(signup.sessionId, change.sessionId),
                                      eq(signup.personId, guest.hostPersonId),
                                      eq(signup.status, SignupStatusEnum.IN)
                                  )
                              )
                        : [];

                    const squad = isDefined(guest.hostPersonId) && !isDefined(host) ? yield* squadService.unsigned(change.sessionId) : [];
                    const squadHost = squad.find(member => member.personId === guest.hostPersonId);

                    if (isDefined(guest.hostPersonId) && !isDefined(host) && !isDefined(squadHost)) {
                        return yield* ActionFailedError.make({ failure: { code: 'host_not_playing' } });
                    }

                    const existing = yield* db
                        .select({ personId: signup.personId })
                        .from(signup)
                        .where(
                            and(
                                eq(signup.sessionId, change.sessionId),
                                eq(signup.isGuest, true),
                                isDefined(guest.hostPersonId)
                                    ? eq(signup.guestOfPersonId, guest.hostPersonId)
                                    : isNull(signup.guestOfPersonId)
                            )
                        );
                    const added: {
                        readonly version: string;
                        readonly personId: PersonIdType;
                        readonly status: SignupStatusEnum.IN | SignupStatusEnum.WAITLISTED;
                    }[] = [];

                    for (let index = 0; index < Math.max(1, Math.min(guest.count, 9)); index += 1) {
                        const hostName = host?.displayName ?? squadHost?.displayName;
                        const numbered = `${isDefined(hostName) ? `${hostName} ` : ''}+${existing.length + index + 1}`;
                        const typed = guest.name?.trim() ?? '';
                        const displayName = isNotEmptyString(typed) && guest.count === 1 ? typed : numbered;
                        const [created] = yield* db
                            .insert(person)
                            .values({ displayName, source: RecordSourceEnum.MANUAL })
                            .returning({ id: person.id });
                        const personId = yield* requireStored(created?.id);
                        const taken = yield* seatService.taken(change.sessionId);
                        const status =
                            guest.isOverLimit === true || !isDefined(game.capacityMax) || taken < game.capacityMax
                                ? SignupStatusEnum.IN
                                : SignupStatusEnum.WAITLISTED;
                        const [stored] = yield* db
                            .insert(signup)
                            .values({ sessionId: change.sessionId, personId, status, isGuest: true, guestOfPersonId: guest.hostPersonId })
                            .returning({ id: signup.id, version: signupVersion });
                        const { id: signupId, version } = yield* requireStored(stored);
                        yield* db.insert(signupEvent).values({ signupId, toStatus: status, actorPersonId: change.actorPersonId });
                        added.push({ personId, status, version });
                    }

                    yield* seatService.fill(change.sessionId, game.capacityMax);
                    yield* auditService.record({
                        communityId: change.communityId,
                        actorPersonId: change.actorPersonId,
                        action: 'signup.guest',
                        entityType: 'session',
                        entityId: change.sessionId,
                        diff: { host: guest.hostPersonId, count: added.length }
                    });

                    return added;
                })
            );
        });

        const markNoShow = Effect.fn('SignupService.markNoShow')(function* (change: RosterChangeInterface, personId: PersonIdType) {
            return yield* db
                .insert(attendance)
                .values({
                    sessionId: change.sessionId,
                    personId,
                    outcome: AttendanceOutcomeEnum.NO_SHOW,
                    source: RecordSourceEnum.MANUAL,
                    recordedBy: change.actorPersonId
                })
                .onConflictDoUpdate({
                    target: [attendance.sessionId, attendance.personId],
                    set: { outcome: AttendanceOutcomeEnum.NO_SHOW, source: RecordSourceEnum.MANUAL }
                });
        });

        const markedNoShows = Effect.fn('SignupService.markedNoShows')(function* (sessionId: SessionIdType) {
            const rows = yield* db
                .select({ personId: attendance.personId })
                .from(attendance)
                .where(
                    and(
                        eq(attendance.sessionId, sessionId),
                        eq(attendance.outcome, AttendanceOutcomeEnum.NO_SHOW),
                        eq(attendance.source, RecordSourceEnum.MANUAL)
                    )
                );

            return new Set(rows.map(row => row.personId));
        });

        // After the game a no-show is attendance only: the sign-up stays and nobody moves up
        const toggleNoShow = Effect.fn('SignupService.toggleNoShow')(function* (change: RosterChangeInterface, personId: PersonIdType) {
            if ((yield* markedNoShows(change.sessionId)).has(personId)) {
                const row = and(eq(attendance.sessionId, change.sessionId), eq(attendance.personId, personId));
                const guests = yield* db
                    .select({ id: signup.id })
                    .from(signup)
                    .where(and(eq(signup.sessionId, change.sessionId), eq(signup.personId, personId), eq(signup.isGuest, true)));

                // A guest never has attendance
                yield* isNotEmptyArray(guests)
                    ? db.delete(attendance).where(row)
                    : db
                          .update(attendance)
                          .set({ outcome: AttendanceOutcomeEnum.ATTENDED, source: RecordSourceEnum.BOT, recordedBy: null })
                          .where(row);
            } else {
                yield* markNoShow(change, personId);
            }

            yield* gamePostService.markStale(change.sessionId, 'both');
        });

        const guestsOf = Effect.fn('SignupService.guestsOf')(function* (sessionId: SessionIdType, hostPersonId: PersonIdType) {
            return yield* db
                .select({ personId: signup.personId })
                .from(signup)
                .where(
                    and(
                        eq(signup.sessionId, sessionId),
                        eq(signup.guestOfPersonId, hostPersonId),
                        eq(signup.isGuest, true),
                        inArray(signup.status, [SignupStatusEnum.IN, SignupStatusEnum.WAITLISTED])
                    )
                );
        });

        const remove = Effect.fn('SignupService.remove')(function* (
            change: RosterChangeInterface,
            removal: { readonly personId: PersonIdType; readonly withGuests: boolean; readonly isNoShow: boolean }
        ) {
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const game = yield* lockedGame(change);
                    const guests = removal.withGuests ? yield* guestsOf(change.sessionId, removal.personId) : [];
                    const removed = [removal.personId, ...guests.map(({ personId }) => personId)];

                    const version = yield* seatService.setStatus(change, removal.personId, SignupStatusEnum.OUT);
                    for (const { personId } of guests) {
                        yield* seatService.setStatus(change, personId, SignupStatusEnum.OUT);
                    }

                    if (removal.isNoShow) {
                        yield* markNoShow(change, removal.personId);
                    }

                    const promoted = yield* seatService.fill(change.sessionId, game.capacityMax);
                    yield* auditService.record({
                        communityId: change.communityId,
                        actorPersonId: change.actorPersonId,
                        action: removal.isNoShow ? 'signup.no_show' : 'signup.remove',
                        entityType: 'session',
                        entityId: change.sessionId,
                        diff: { removed, promoted: promoted.map(({ personId }) => personId) }
                    });

                    return { removed, promoted, version: yield* requireStored(version) };
                })
            );
        });

        const join = Effect.fn('SignupService.join')(function* (
            change: RosterChangeInterface,
            personIds: readonly PersonIdType[],
            isOverLimit = false
        ) {
            if (!isNotEmptyArray(personIds)) {
                return { joined: [], waiting: [] };
            }

            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const game = yield* lockedGame(change);
                    const known = yield* db
                        .select({ personId: signup.personId, status: signup.status, role: signup.role, isGuest: signup.isGuest })
                        .from(signup)
                        .where(and(eq(signup.sessionId, change.sessionId), inArray(signup.personId, [...personIds])));
                    const coming = personIds.filter(
                        personId => known.find(row => row.personId === personId)?.status !== SignupStatusEnum.IN
                    );

                    // A guest can return only to the same game, never through the community directory
                    const members = coming.filter(id => !known.some(row => row.personId === id && row.isGuest));
                    if (!(yield* personService.belongTo(change.communityId, members))) {
                        return yield* ActionFailedError.make({ failure: { code: 'person_not_found' } });
                    }
                    const free = isDefined(game.capacityMax)
                        ? game.capacityMax - (yield* seatService.taken(change.sessionId))
                        : coming.length;
                    const field = coming.filter(id => !known.some(row => row.personId === id && row.role === SignupRoleEnum.GK));
                    const waiting = isOverLimit ? [] : field.slice(Math.max(0, free));
                    const joined = coming.filter(id => !waiting.includes(id));

                    for (const personId of joined) {
                        yield* seatService.setStatus(change, personId, SignupStatusEnum.IN);
                    }

                    for (const personId of waiting) {
                        yield* seatService.setStatus(change, personId, SignupStatusEnum.WAITLISTED);
                    }

                    yield* seatService.clearNoShows(change.sessionId, personIds);
                    yield* seatService.fill(change.sessionId, game.capacityMax);

                    yield* auditService.record({
                        communityId: change.communityId,
                        actorPersonId: change.actorPersonId,
                        action: 'signup.join',
                        entityType: 'session',
                        entityId: change.sessionId,
                        diff: { joined, waiting }
                    });

                    return { joined, waiting };
                })
            );
        });

        const undoRoster = Effect.fn('SignupService.undoRoster')(
            function* (
                change: RosterChangeInterface,
                inverse: {
                    readonly kind: 'guest' | 'no_show';
                    readonly personId: PersonIdType;
                    readonly version: string;
                    readonly promoted?: PersonIdType | undefined;
                }
            ) {
                yield* lockedGame(change);
                const { personId, version } = inverse;
                const [seat] = yield* db
                    .select({ version: signupVersion })
                    .from(signup)
                    .where(and(eq(signup.sessionId, change.sessionId), eq(signup.personId, personId)));
                if (seat?.version !== version || (yield* publishClaim.isPublishing(change.sessionId))) {
                    return yield* ActionFailedError.make({ failure: { code: 'lineup_changed' } });
                }
                if (inverse.kind === 'guest') {
                    return yield* remove(change, { personId, withGuests: false, isNoShow: false }).pipe(Effect.asVoid);
                }
                return yield* join(change, [personId], !isDefined(inverse.promoted)).pipe(Effect.asVoid);
            },
            work => db.transaction(() => work)
        );

        return { undoRoster, addGuests, markedNoShows, toggleNoShow, guestsOf, remove, join };
    })
}) {
    static readonly layer = Layer.effect(SignupService, SignupService.make);
}
