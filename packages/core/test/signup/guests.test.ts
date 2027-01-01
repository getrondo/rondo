import { expect, layer } from '@effect/vitest';
import { type SessionIdType, MembershipStatusEnum, RecordSourceEnum, SignupStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, attendance, lineupEntry, signup, team, teamMember, AttendanceOutcomeEnum, EntryResolutionEnum } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { PersonService } from '../../src/person/service/person.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { ScheduleService } from '../../src/schedule/service/schedule.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { SeatService } from '../../src/signup/service/seat.service.ts';
import { SignupService } from '../../src/signup/service/signup.service.ts';
import { CoreTestLayer, seedGame } from '../../src/testing.ts';

const afterGame = new Date('2026-12-05T00:00:00Z');
const squadAt = new Date('2026-12-04T17:00:00Z');
const beforeSquad = new Date('2026-12-04T16:00:00Z');
const afterSquad = new Date('2026-12-04T18:00:00Z');
const attendedAfterFinishing = Effect.fn('test.attendedAfterFinishing')(function* (sessionId: SessionIdType) {
    const scheduleService = yield* ScheduleService;
    const db = yield* DbService;
    yield* scheduleService.finishPast(afterGame);

    return yield* db.select({ personId: attendance.personId }).from(attendance).where(eq(attendance.sessionId, sessionId));
});

layer(CoreTestLayer, { timeout: 60_000 })('guests of one game', it => {
    it.effect('keeps a guest queued while a typed squad without a poll holds every seat', () =>
        recordTelegram(function* () {
            const signupService = yield* SignupService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* seedGame('guests-typed-seats', 2);
            const squad = yield* Effect.all(
                Array.from([1, 2], index =>
                    telegramAccountService.syncMember(
                        communityId,
                        { id: BigInt(88_400 + index), firstName: `Seat${index}` },
                        MembershipStatusEnum.ACTIVE
                    )
                ),
                { concurrency: 1 }
            );
            yield* db.insert(team).values({ sessionId, ordinal: 1, publishedAt: squadAt });
            yield* db.insert(lineupEntry).values(
                squad.map((personId, index) => ({
                    sessionId,
                    messageId: 1,
                    teamOrdinal: 1,
                    position: index + 1,
                    personId,
                    resolvedBy: EntryResolutionEnum.MANUAL
                }))
            );
            const [guest] = yield* signupService.addGuests(
                { communityId, sessionId, actorPersonId: null },
                { hostPersonId: requiredId(squad[0]), count: 1, name: null }
            );
            const [stored] = yield* db
                .select({ status: signup.status })
                .from(signup)
                .where(eq(signup.personId, requiredId(guest?.personId)));

            expect(guest?.status).toBe('waitlisted');
            expect(stored?.status).toBe('waitlisted');
        })
    );

    it.effect('counts a typed squad member whose «no» is older than the squad and keeps the attendance of the undecided', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* seedGame('guests-older-no');
            const stayedPlayers = yield* Effect.all(
                Array.from([1, 2, 3, 4], index =>
                    telegramAccountService.syncMember(
                        communityId,
                        { id: BigInt(88_300 + index), firstName: `Typed${index}` },
                        MembershipStatusEnum.ACTIVE
                    )
                ),
                { concurrency: 1 }
            );
            const stayed = requiredId(stayedPlayers[0]);
            const early = requiredId(stayedPlayers[1]);
            const late = requiredId(stayedPlayers[2]);
            const undecided = requiredId(stayedPlayers[3]);
            yield* db.insert(signup).values([
                { sessionId, personId: stayed, status: SignupStatusEnum.IN },
                { sessionId, personId: early, status: SignupStatusEnum.OUT, updatedAt: beforeSquad },
                { sessionId, personId: late, status: SignupStatusEnum.OUT, updatedAt: afterSquad }
            ]);
            yield* db.insert(team).values({ sessionId, ordinal: 1, publishedAt: squadAt });
            yield* db.insert(lineupEntry).values(
                [stayed, early, late].map((personId, index) => ({
                    sessionId,
                    messageId: 1,
                    teamOrdinal: 1,
                    position: index + 1,
                    personId,
                    resolvedBy: EntryResolutionEnum.MANUAL
                }))
            );
            yield* db.insert(attendance).values([
                { sessionId, personId: late, outcome: AttendanceOutcomeEnum.ATTENDED, source: RecordSourceEnum.BOT },
                { sessionId, personId: undecided, outcome: AttendanceOutcomeEnum.ATTENDED, source: RecordSourceEnum.BOT }
            ]);
            const attended = yield* attendedAfterFinishing(sessionId);

            expect(attended.map(row => row.personId).toSorted()).toEqual([stayed, early, undecided].toSorted());
        })
    );

    it.effect('reconciles the automatic attendance with the final roster and keeps what an admin marked', () =>
        recordTelegram(function* () {
            const scheduleService = yield* ScheduleService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* seedGame('guests-reconciled');
            const stayedPlayers = yield* Effect.all(
                Array.from([1, 2, 3], index =>
                    telegramAccountService.syncMember(
                        communityId,
                        { id: BigInt(88_200 + index), firstName: `Final${index}` },
                        MembershipStatusEnum.ACTIVE
                    )
                ),
                { concurrency: 1 }
            );
            const stayed = requiredId(stayedPlayers[0]);
            const gone = requiredId(stayedPlayers[1]);
            const marked = requiredId(stayedPlayers[2]);
            yield* db.insert(signup).values([
                { sessionId, personId: stayed, status: SignupStatusEnum.IN },
                { sessionId, personId: gone, status: SignupStatusEnum.OUT },
                { sessionId, personId: marked, status: SignupStatusEnum.IN }
            ]);
            yield* db.insert(attendance).values([
                { sessionId, personId: gone, outcome: AttendanceOutcomeEnum.ATTENDED, source: RecordSourceEnum.BOT },
                { sessionId, personId: marked, outcome: AttendanceOutcomeEnum.NO_SHOW, source: RecordSourceEnum.MANUAL }
            ]);
            yield* scheduleService.finishPast(afterGame);
            const rows = yield* db
                .select({ personId: attendance.personId, outcome: attendance.outcome })
                .from(attendance)
                .where(eq(attendance.sessionId, sessionId));

            expect(rows.toSorted((a, b) => a.personId.localeCompare(b.personId))).toEqual(
                [
                    { personId: stayed, outcome: 'attended' },
                    { personId: marked, outcome: 'no_show' }
                ].toSorted((a, b) => a.personId.localeCompare(b.personId))
            );
        })
    );

    it.effect('keeps a guest inside his game: not found, not joinable elsewhere and never counted as attended', () =>
        recordTelegram(function* () {
            const seatService = yield* SeatService;
            const signupService = yield* SignupService;
            const telegramAccountService = yield* TelegramAccountService;
            const personService = yield* PersonService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* seedGame('guests-one-game');
            const host = yield* telegramAccountService.syncMember(
                communityId,
                { id: 88_001n, firstName: 'Hostname' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(signup).values({ sessionId, personId: host, status: SignupStatusEnum.IN });
            const change = { communityId, sessionId, actorPersonId: null };
            const [guest] = yield* signupService.addGuests(change, { hostPersonId: host, count: 1, name: 'Visitor' });
            const guestId = requiredId(guest?.personId);
            const other = yield* sessionService.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-12-11',
                localTime: '19:30',
                venueId: null,
                capacityMax: null,
                title: null,
                actorPersonId: null
            });
            const found = yield* personService.search(communityId, 'Visitor', 10);
            const inScope = yield* personService.belongTo(communityId, [guestId]);
            const candidates = yield* seatService.joinCandidates(communityId, other, 50);
            const elsewhere = yield* signupService
                .join({ communityId, sessionId: other, actorPersonId: null }, [guestId])
                .pipe(Effect.flip);
            const again = yield* signupService.join(change, [guestId, host]);
            yield* signupService.remove(change, { personId: guestId, withGuests: false, isNoShow: true });
            expect(yield* signupService.join(change, [guestId])).toEqual({ joined: [guestId], waiting: [] });
            const attended = yield* attendedAfterFinishing(sessionId);

            expect(found).toEqual([]);
            expect(inScope).toBe(false);
            expect(candidates.map(entry => entry.personId)).not.toContain(guestId);
            expect(elsewhere).toMatchObject({ failure: { code: 'person_not_found' } });
            expect(again).toEqual({ joined: [], waiting: [] });
            expect(attended.map(row => row.personId)).toEqual([host]);
        })
    );

    it.effect('counts the bot-posted squad first, never a guest of any status and never someone who left', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* seedGame('guests-attended');
            const people = yield* Effect.all(
                Array.from([1, 2, 3, 4], index =>
                    telegramAccountService.syncMember(
                        communityId,
                        { id: BigInt(88_100 + index), firstName: `Played${index}` },
                        MembershipStatusEnum.ACTIVE
                    )
                ),
                { concurrency: 1 }
            );
            const stayed = requiredId(people[0]);
            const left = requiredId(people[1]);
            const imported = requiredId(people[2]);
            const guest = requiredId(people[3]);
            yield* db.insert(signup).values([
                { sessionId, personId: stayed, status: SignupStatusEnum.IN },
                { sessionId, personId: left, status: SignupStatusEnum.OUT, updatedAt: afterSquad },
                { sessionId, personId: guest, status: SignupStatusEnum.WAITLISTED, isGuest: true }
            ]);
            const [squad] = yield* db.insert(team).values({ sessionId, ordinal: 1, publishedAt: squadAt }).returning({ id: team.id });
            yield* db
                .insert(teamMember)
                .values([stayed, left, guest].map(personId => ({ teamId: requiredId(squad?.id), sessionId, personId })));
            yield* db.insert(lineupEntry).values({
                sessionId,
                messageId: 1,
                teamOrdinal: 1,
                position: 1,
                personId: imported,
                resolvedBy: EntryResolutionEnum.MANUAL
            });
            const attended = yield* attendedAfterFinishing(sessionId);

            expect(attended.map(row => row.personId)).toEqual([stayed]);
        })
    );
});
