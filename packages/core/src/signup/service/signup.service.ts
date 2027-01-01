import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { requireStored, DbService, attendance, person, signup, signupEvent } from '@rondo/db';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { SquadService } from '../../lineup/service/squad.service.ts';
import { PersonService } from '../../person/service/person.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { SessionService } from '../../session/service/session.service.ts';

import { SeatService } from './seat.service.ts';

import type { RosterChangeInterface } from '../interface/roster-change.interface.ts';
import type { SessionIdType, PersonIdType } from '@rondo/contracts';
export class SignupService extends Context.Service<SignupService>()('@rondo/core/SignupService', {
    make: Effect.gen(function* () {
        const seatService = yield* SeatService;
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

        const setStatus = Effect.fn('SignupService.setStatus')(function* (
            change: RosterChangeInterface,
            personId: PersonIdType,
            status: 'in' | 'out' | 'waitlisted'
        ) {
            const [previous] = yield* db
                .select({ id: signup.id, status: signup.status })
                .from(signup)
                .where(and(eq(signup.sessionId, change.sessionId), eq(signup.personId, personId)));

            // Repeating a roster addition must not move the waiting time
            if (previous?.status === 'waitlisted' && status === 'waitlisted') {
                return;
            }

            const [stored] = yield* db
                .insert(signup)
                .values({ sessionId: change.sessionId, personId, status })
                .onConflictDoUpdate({ target: [signup.sessionId, signup.personId], set: { status } })
                .returning({ id: signup.id });
            const signupId = yield* requireStored(stored?.id);

            if (previous?.status !== status) {
                yield* db.insert(signupEvent).values({
                    signupId,
                    fromStatus: previous?.status ?? null,
                    toStatus: status,
                    actorPersonId: change.actorPersonId
                });
            }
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
                                      eq(signup.status, 'in')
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
                    const added: { readonly personId: PersonIdType; readonly status: 'in' | 'waitlisted' }[] = [];

                    for (let index = 0; index < Math.max(1, Math.min(guest.count, 9)); index += 1) {
                        const hostName = host?.displayName ?? squadHost?.displayName;
                        const numbered = `${isDefined(hostName) ? `${hostName} ` : ''}+${existing.length + index + 1}`;
                        const typed = guest.name?.trim() ?? '';
                        const displayName = isNotEmptyString(typed) && guest.count === 1 ? typed : numbered;
                        const [created] = yield* db.insert(person).values({ displayName, source: 'manual' }).returning({ id: person.id });
                        const personId = yield* requireStored(created?.id);
                        const taken = yield* seatService.taken(change.sessionId);
                        const status =
                            guest.isOverLimit === true || !isDefined(game.capacityMax) || taken < game.capacityMax ? 'in' : 'waitlisted';
                        const [stored] = yield* db
                            .insert(signup)
                            .values({ sessionId: change.sessionId, personId, status, isGuest: true, guestOfPersonId: guest.hostPersonId })
                            .returning({ id: signup.id });
                        const signupId = yield* requireStored(stored?.id);
                        yield* db.insert(signupEvent).values({ signupId, toStatus: status, actorPersonId: change.actorPersonId });
                        added.push({ personId, status });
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
                .values({ sessionId: change.sessionId, personId, outcome: 'no_show', source: 'manual', recordedBy: change.actorPersonId })
                .onConflictDoUpdate({ target: [attendance.sessionId, attendance.personId], set: { outcome: 'no_show', source: 'manual' } });
        });

        const markedNoShows = Effect.fn('SignupService.markedNoShows')(function* (sessionId: SessionIdType) {
            const rows = yield* db
                .select({ personId: attendance.personId })
                .from(attendance)
                .where(and(eq(attendance.sessionId, sessionId), eq(attendance.outcome, 'no_show'), eq(attendance.source, 'manual')));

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
                    : db.update(attendance).set({ outcome: 'attended', source: 'bot', recordedBy: null }).where(row);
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
                        inArray(signup.status, ['in', 'waitlisted'])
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

                    for (const personId of removed) {
                        yield* setStatus(change, personId, 'out');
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

                    return { removed, promoted };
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
                        .select({ personId: signup.personId, status: signup.status })
                        .from(signup)
                        .where(and(eq(signup.sessionId, change.sessionId), inArray(signup.personId, [...personIds])));
                    const coming = personIds.filter(personId => known.find(row => row.personId === personId)?.status !== 'in');

                    if (!(yield* personService.belongTo(change.communityId, coming))) {
                        return yield* ActionFailedError.make({ failure: { code: 'person_not_found' } });
                    }
                    const free = isDefined(game.capacityMax)
                        ? game.capacityMax - (yield* seatService.taken(change.sessionId))
                        : coming.length;
                    const joined = isOverLimit ? coming : coming.slice(0, Math.max(0, free));
                    const waiting = coming.filter(personId => !joined.includes(personId));

                    for (const personId of joined) {
                        yield* setStatus(change, personId, 'in');
                    }

                    for (const personId of waiting) {
                        yield* setStatus(change, personId, 'waitlisted');
                    }

                    if (isNotEmptyArray(joined)) {
                        yield* db
                            .delete(attendance)
                            .where(
                                and(
                                    eq(attendance.sessionId, change.sessionId),
                                    inArray(attendance.personId, joined),
                                    eq(attendance.outcome, 'no_show'),
                                    eq(attendance.source, 'manual')
                                )
                            );
                    }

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

        return { addGuests, markedNoShows, toggleNoShow, guestsOf, remove, join };
    })
}) {
    static readonly layer = Layer.effect(SignupService, SignupService.make);
}
