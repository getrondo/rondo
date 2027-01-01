import { isDefined, isEmptyArray } from '@rnw-community/shared';
import {
    PersonIdSchema,
    RecordSourceEnum,
    SessionStatusEnum,
    SignupRoleEnum,
    SignupStatusEnum,
    type SessionIdType,
    type CommunityIdType,
    type PersonIdType
} from '@rondo/contracts';
import {
    DbService,
    requireStored,
    attendance,
    AttendanceOutcomeEnum,
    person,
    session,
    signup,
    signupEvent,
    GamePostKindEnum
} from '@rondo/db';
import { and, asc, count, eq, ne, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { SquadService } from '../../lineup/service/squad.service.ts';
import { primaryAccount } from '../../person/util/primary-account.util.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { isClosed } from '../../session/util/is-closed.util.ts';
import { signupVersion } from '../constant/signup-version.constant.ts';
import { queueOf } from '../util/queue-of.util.ts';

import type { PromotedPlayerInterface } from '../interface/promoted-player.interface.ts';
import type { RosterChangeInterface } from '../interface/roster-change.interface.ts';

const CandidatesSchema = Schema.Struct({ rows: Schema.Array(Schema.Struct({ person_id: PersonIdSchema, display_name: Schema.String })) });

export class SeatService extends Context.Service<SeatService>()('@rondo/core/SeatService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const squadService = yield* SquadService;
        const gamePostService = yield* GamePostService;

        const fieldPlayersIn = Effect.fn('SeatService.fieldPlayersIn')(function* (
            sessionId: SessionIdType,
            exceptPersonId: PersonIdType | null
        ) {
            const conditions = [
                eq(signup.sessionId, sessionId),
                eq(signup.status, SignupStatusEnum.IN),
                eq(signup.role, SignupRoleEnum.FIELD),
                ...(isDefined(exceptPersonId) ? [ne(signup.personId, exceptPersonId)] : [])
            ];
            const [row] = yield* db
                .select({ value: count() })
                .from(signup)
                .where(and(...conditions));

            return row?.value ?? 0;
        });

        // Seats: field players who said yes, and squad members who play without a «yes»
        const taken = Effect.fn('SeatService.taken')(function* (sessionId: SessionIdType, exceptPersonId: PersonIdType | null = null) {
            const unsigned = yield* squadService.unsigned(sessionId);
            const seated = unsigned.filter(member => member.role === SignupRoleEnum.FIELD && member.personId !== exceptPersonId);

            return (yield* fieldPlayersIn(sessionId, exceptPersonId)) + seated.length;
        });

        const promotions = Effect.fn('SeatService.promotions')(function* (sessionId: SessionIdType, capacityMax: number | null) {
            const occupied = yield* taken(sessionId);
            const freeSeats = isDefined(capacityMax) ? capacityMax - occupied : null;
            if (isDefined(freeSeats) && freeSeats <= 0) {
                return { occupied, waiting: [] };
            }

            const account = primaryAccount(db, sessionId);
            const queue = db
                .select({ id: signup.id, personId: signup.personId, displayName: person.displayName, tgUserId: account.tgUserId })
                .from(signup)
                .innerJoin(person, eq(person.id, signup.personId))
                .leftJoin(account, eq(account.personId, signup.personId))
                .where(and(eq(signup.sessionId, sessionId), eq(signup.status, SignupStatusEnum.WAITLISTED)))
                .orderBy(asc(signup.updatedAt), asc(signup.id));
            const waiting = yield* isDefined(freeSeats) ? queue.limit(freeSeats) : queue;
            return { occupied, waiting };
        });

        const promoteWaitlisted = Effect.fn('SeatService.promoteWaitlisted')(function* (
            sessionId: SessionIdType,
            capacityMax: number | null
        ) {
            const { waiting } = yield* promotions(sessionId, capacityMax);
            for (const entry of waiting) {
                yield* db.update(signup).set({ status: SignupStatusEnum.IN }).where(eq(signup.id, entry.id));
                yield* db
                    .insert(signupEvent)
                    .values({ signupId: entry.id, fromStatus: SignupStatusEnum.WAITLISTED, toStatus: SignupStatusEnum.IN });
            }

            return waiting.map(({ personId, displayName, tgUserId }): PromotedPlayerInterface => ({ personId, displayName, tgUserId }));
        });

        const refreshFullness = Effect.fn('SeatService.refreshFullness')(function* (sessionId: SessionIdType, capacityMax: number | null) {
            const occupied = isDefined(capacityMax) ? yield* taken(sessionId) : 0;
            const [current] = yield* db.select({ status: session.status }).from(session).where(eq(session.id, sessionId));

            if (current?.status === SessionStatusEnum.OPEN && isDefined(capacityMax) && occupied >= capacityMax) {
                yield* db.update(session).set({ status: SessionStatusEnum.FULL }).where(eq(session.id, sessionId));
            }

            if (current?.status === SessionStatusEnum.FULL && (!isDefined(capacityMax) || occupied < capacityMax)) {
                yield* db.update(session).set({ status: SessionStatusEnum.OPEN }).where(eq(session.id, sessionId));
            }
        });

        const fill = Effect.fn('SeatService.fill')(function* (sessionId: SessionIdType, capacityMax: number | null) {
            const promoted = yield* promoteWaitlisted(sessionId, capacityMax);
            yield* gamePostService.markStale(sessionId, GamePostKindEnum.LIST);
            yield* refreshFullness(sessionId, capacityMax);

            return promoted;
        });

        const lockSession = Effect.fn('SeatService.lockSession')(function* (sessionId: SessionIdType) {
            const [row] = yield* db
                .select({ status: session.status, capacityMax: session.capacityMax, version: sql<string>`xmin::text` })
                .from(session)
                .where(eq(session.id, sessionId))
                .for('update');

            return Option.fromNullishOr(row).pipe(Option.filter(({ status }) => !isClosed(status)));
        });

        const setStatus = Effect.fn('SeatService.setStatus')(function* (
            change: Pick<RosterChangeInterface, 'sessionId' | 'actorPersonId'> & {
                readonly role?: SignupRoleEnum;
                readonly expectedVersion?: string;
            },
            personId: PersonIdType,
            status: SignupStatusEnum.IN | SignupStatusEnum.OUT | SignupStatusEnum.WAITLISTED
        ) {
            const [previous] = yield* db
                .select({ role: signup.role, status: signup.status, version: signupVersion })
                .from(signup)
                .where(and(eq(signup.sessionId, change.sessionId), eq(signup.personId, personId)));

            if (isDefined(change.expectedVersion) && previous?.version !== change.expectedVersion) {
                return null;
            }
            // Keep the queue order on repeated yes votes. Another no still supersedes a manual change.
            const squad = !isDefined(previous) && status === SignupStatusEnum.OUT ? yield* squadService.unsigned(change.sessionId) : [];
            const role = change.role ?? previous?.role ?? squad.find(member => member.personId === personId)?.role ?? SignupRoleEnum.FIELD;
            if (previous?.status === SignupStatusEnum.WAITLISTED && status === SignupStatusEnum.WAITLISTED && previous.role === role) {
                return previous.version;
            }

            const [stored] = yield* db
                .insert(signup)
                .values({ sessionId: change.sessionId, personId, status, role })
                .onConflictDoUpdate({ target: [signup.sessionId, signup.personId], set: { status, role } })
                .returning({ id: signup.id, version: signupVersion });
            const { id: signupId, version } = yield* requireStored(stored);

            if (previous?.status !== status) {
                yield* db.insert(signupEvent).values({
                    signupId,
                    fromStatus: previous?.status ?? null,
                    toStatus: status,
                    actorPersonId: change.actorPersonId
                });
            }
            return version;
        });

        const clearNoShows = Effect.fn('SeatService.clearNoShows')(function* (
            sessionId: SessionIdType,
            personIds: readonly PersonIdType[]
        ) {
            yield* db
                .delete(attendance)
                .where(
                    and(
                        eq(attendance.sessionId, sessionId),
                        inArray(attendance.personId, [...personIds]),
                        eq(attendance.outcome, AttendanceOutcomeEnum.NO_SHOW),
                        eq(attendance.source, RecordSourceEnum.MANUAL)
                    )
                );
        });

        const roster = Effect.fn('SeatService.roster')(function* (sessionId: SessionIdType) {
            const host = alias(person, 'host');
            const account = primaryAccount(db, sessionId);

            return yield* db
                .select({
                    personId: signup.personId,
                    hostName: host.displayName,
                    tgUserId: account.tgUserId,
                    updatedAt: signup.updatedAt,
                    version: signupVersion,
                    displayName: person.displayName,
                    role: signup.role,
                    status: signup.status,
                    isGuest: signup.isGuest,
                    hostId: signup.guestOfPersonId
                })
                .from(signup)
                .innerJoin(person, eq(person.id, signup.personId))
                .leftJoin(account, eq(account.personId, signup.personId))
                .leftJoin(host, eq(host.id, signup.guestOfPersonId))
                .where(eq(signup.sessionId, sessionId))
                .orderBy(asc(signup.createdAt), asc(signup.id));
        });

        const players = Effect.fn('SeatService.players')(function* (sessionId: SessionIdType, absent?: ReadonlySet<PersonIdType>) {
            const rows = yield* roster(sessionId);
            const squad = yield* squadService.unsigned(sessionId, rows);
            const seated = [...rows.filter(entry => entry.status === SignupStatusEnum.IN), ...squad].filter(
                entry => !absent?.has(entry.personId)
            );
            const signed = seated.filter(entry => entry.role === SignupRoleEnum.FIELD);
            const keepers = seated.filter(entry => entry.role === SignupRoleEnum.GK);
            const known = new Set([...rows, ...squad].map(row => row.personId));
            return { rows, signed, keepers, waiting: queueOf(rows), known };
        });

        // The caller holds the session lock and has excluded anyone already on the roster or in the queue
        const seatFree = Effect.fn('SeatService.seatFree')(function* (
            { id: sessionId, capacityMax }: Pick<typeof session.$inferSelect, 'id' | 'capacityMax'>,
            current: Effect.Success<ReturnType<typeof players>>,
            candidates: readonly PersonIdType[]
        ) {
            const available = isDefined(capacityMax) ? Math.max(0, capacityMax - current.signed.length) : candidates.length;
            const status = SignupStatusEnum.IN;
            const free = isEmptyArray(current.waiting) ? candidates.slice(0, available) : [];
            if (isEmptyArray(free)) {
                return new Map<PersonIdType, string>();
            }
            const stored = yield* db
                .insert(signup)
                .values(free.map(personId => ({ sessionId, personId, status })))
                .returning({ signupId: signup.id, personId: signup.personId, version: signupVersion });
            yield* db
                .insert(signupEvent)
                .values(stored.map(({ signupId, personId }) => ({ signupId, actorPersonId: personId, toStatus: status })));
            yield* clearNoShows(sessionId, free);
            yield* fill(sessionId, capacityMax);
            return new Map(stored.map(row => [row.personId, row.version]));
        });

        const joinCandidates = Effect.fn('SeatService.joinCandidates')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType,
            limit: number
        ) {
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

        return { players, seatFree, setStatus, clearNoShows, taken, promotions, fill, lockSession, roster, joinCandidates };
    })
}) {
    static readonly layer = Layer.effect(SeatService, SeatService.make);
}
