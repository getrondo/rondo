import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { DbService, attendance, person, signup, signupEvent } from '@rondo/db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { AuditService } from '../audit/service/audit.service.ts';
import { SquadService } from '../lineup/service/squad.service.ts';
import { PersonService } from '../person/service/person.service.ts';
import { GamePostService } from '../post/service/game-post.service.ts';
import { SessionService } from '../session/service/session.service.ts';

import { fillFreeSeats, lockSession, seatsTaken } from './signup.service';

const CandidatesSchema = Schema.Struct({ rows: Schema.Array(Schema.Struct({ person_id: Schema.String, display_name: Schema.String })) });

interface RosterChange {
    readonly communityId: string;
    readonly sessionId: string;
    readonly actorPersonId: string | null;
}

const lockedGame = Effect.fn('Core.lockedGame')(function* (change: RosterChange) {
    const sessionService = yield* SessionService;

    yield* sessionService.require(change.communityId, change.sessionId);
    const locked = yield* lockSession(change.sessionId);

    return Option.isSome(locked) ? locked.value : yield* ActionFailedError.make({ failure: { code: 'game_over' } });
});

const setStatus = Effect.fn('Core.setRosterStatus')(function* (
    change: RosterChange,
    personId: string,
    status: 'in' | 'out' | 'waitlisted'
) {
    const db = yield* DbService;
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

    if (previous?.status !== status) {
        yield* db.insert(signupEvent).values({
            signupId: stored?.id ?? '',
            fromStatus: previous?.status ?? null,
            toStatus: status,
            actorPersonId: change.actorPersonId
        });
    }
});

export const addGuests = Effect.fn('Core.addGuests')(function* (
    change: RosterChange,
    guest: { readonly hostPersonId: string | null; readonly count: number; readonly name: string | null; readonly isOverLimit?: boolean }
) {
    const db = yield* DbService;

    return yield* db.transaction(() =>
        Effect.gen(function* () {
            const squadService = yield* SquadService;

            const auditService = yield* AuditService;

            const game = yield* lockedGame(change);

            if (isDefined(guest.hostPersonId)) {
                yield* db.select({ id: person.id }).from(person).where(eq(person.id, guest.hostPersonId)).for('share');
            }

            const [host] = isDefined(guest.hostPersonId)
                ? yield* db
                      .select({ displayName: person.displayName })
                      .from(signup)
                      .innerJoin(person, eq(person.id, signup.personId))
                      .where(and(eq(signup.sessionId, change.sessionId), eq(signup.personId, guest.hostPersonId), eq(signup.status, 'in')))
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
                        isDefined(guest.hostPersonId) ? eq(signup.guestOfPersonId, guest.hostPersonId) : isNull(signup.guestOfPersonId)
                    )
                );
            const added: { readonly personId: string; readonly status: 'in' | 'waitlisted' }[] = [];

            for (let index = 0; index < Math.max(1, Math.min(guest.count, 9)); index += 1) {
                const hostName = host?.displayName ?? squadHost?.displayName;
                const numbered = `${isDefined(hostName) ? `${hostName} ` : ''}+${existing.length + index + 1}`;
                const typed = guest.name?.trim() ?? '';
                const displayName = isNotEmptyString(typed) && guest.count === 1 ? typed : numbered;
                const [created] = yield* db.insert(person).values({ displayName, source: 'manual' }).returning({ id: person.id });
                const personId = created?.id ?? '';
                const taken = yield* seatsTaken(change.sessionId);
                const status = guest.isOverLimit === true || !isDefined(game.capacityMax) || taken < game.capacityMax ? 'in' : 'waitlisted';
                const [stored] = yield* db
                    .insert(signup)
                    .values({ sessionId: change.sessionId, personId, status, isGuest: true, guestOfPersonId: guest.hostPersonId })
                    .returning({ id: signup.id });
                yield* db.insert(signupEvent).values({ signupId: stored?.id ?? '', toStatus: status, actorPersonId: change.actorPersonId });
                added.push({ personId, status });
            }

            yield* fillFreeSeats(change.sessionId, game.capacityMax);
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

const markNoShow = Effect.fn('Core.markNoShow')(function* (change: RosterChange, personId: string) {
    const db = yield* DbService;
    return yield* db
        .insert(attendance)
        .values({ sessionId: change.sessionId, personId, outcome: 'no_show', source: 'manual', recordedBy: change.actorPersonId })
        .onConflictDoUpdate({ target: [attendance.sessionId, attendance.personId], set: { outcome: 'no_show', source: 'manual' } });
});

export const markedNoShows = Effect.fn('Core.markedNoShows')(function* (sessionId: string) {
    const db = yield* DbService;
    const rows = yield* db
        .select({ personId: attendance.personId })
        .from(attendance)
        .where(and(eq(attendance.sessionId, sessionId), eq(attendance.outcome, 'no_show'), eq(attendance.source, 'manual')));

    return new Set(rows.map(row => row.personId));
});

// After the game a no-show is attendance only: the sign-up stays and nobody moves up
export const toggleNoShow = Effect.fn('Core.toggleNoShow')(function* (change: RosterChange, personId: string) {
    const gamePostService = yield* GamePostService;

    const db = yield* DbService;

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

export const guestsOf = Effect.fn('Core.guestsOf')(function* (sessionId: string, hostPersonId: string) {
    const db = yield* DbService;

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

export const removeFromGame = Effect.fn('Core.removeFromGame')(function* (
    change: RosterChange,
    removal: { readonly personId: string; readonly withGuests: boolean; readonly isNoShow: boolean }
) {
    const db = yield* DbService;

    return yield* db.transaction(() =>
        Effect.gen(function* () {
            const auditService = yield* AuditService;

            const game = yield* lockedGame(change);
            const guests = removal.withGuests ? yield* guestsOf(change.sessionId, removal.personId) : [];
            const removed = [removal.personId, ...guests.map(({ personId }) => personId)];

            for (const personId of removed) {
                yield* setStatus(change, personId, 'out');
            }

            if (removal.isNoShow) {
                yield* markNoShow(change, removal.personId);
            }

            const promoted = yield* fillFreeSeats(change.sessionId, game.capacityMax);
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

export const joinGame = Effect.fn('Core.joinGame')(function* (change: RosterChange, personIds: readonly string[], isOverLimit = false) {
    const db = yield* DbService;

    if (!isNotEmptyArray(personIds)) {
        return { joined: [], waiting: [] };
    }

    return yield* db.transaction(() =>
        Effect.gen(function* () {
            const personService = yield* PersonService;

            const auditService = yield* AuditService;

            const game = yield* lockedGame(change);
            const known = yield* db
                .select({ personId: signup.personId, status: signup.status })
                .from(signup)
                .where(and(eq(signup.sessionId, change.sessionId), inArray(signup.personId, [...personIds])));
            const coming = personIds.filter(personId => known.find(row => row.personId === personId)?.status !== 'in');

            if (!(yield* personService.belongTo(change.communityId, coming))) {
                return yield* ActionFailedError.make({ failure: { code: 'person_not_found' } });
            }
            const free = isDefined(game.capacityMax) ? game.capacityMax - (yield* seatsTaken(change.sessionId)) : coming.length;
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

            yield* fillFreeSeats(change.sessionId, game.capacityMax);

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

export const joinCandidates = Effect.fn('Core.joinCandidates')(function* (communityId: string, sessionId: string, limit: number) {
    const db = yield* DbService;
    const result = yield* db.execute(sql`
        with game as (select local_date from scheduling.session where id = ${sessionId}::uuid and community_id = ${communityId}::uuid)
        select person.id as person_id, person.display_name, count(played.session_id)::int as games
        from identity.person person
        join org.membership member on member.person_id = person.id and member.community_id = ${communityId}::uuid and member.status = 'active'
        cross join game
        left join scheduling.attendance played on played.person_id = person.id and played.outcome = 'attended' and exists (
            select 1 from scheduling.session earlier where earlier.id = played.session_id and earlier.community_id = ${communityId}::uuid
                and extract(dow from earlier.local_date) = extract(dow from game.local_date)
                and earlier.local_date >= game.local_date - 84 and earlier.local_date < game.local_date
        )
        where person.merged_into_person_id is null and not exists (
            select 1 from scheduling.signup seat where seat.session_id = ${sessionId}::uuid and seat.person_id = person.id and seat.status = 'in'
        )
        group by person.id, person.display_name
        order by games desc, person.display_name
        limit ${limit}
    `);
    const { rows } = yield* Schema.decodeUnknownEffect(CandidatesSchema)(result).pipe(Effect.orDie);

    return rows.map(row => ({ personId: row.person_id, displayName: row.display_name }));
});
