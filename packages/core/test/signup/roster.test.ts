import { expect, layer } from '@effect/vitest';
import { type SessionIdType, type PersonIdType, MembershipStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import { testId, requiredId } from '@rondo/contracts/testing';
import { DbService, auditLog, signup, signupEvent, telegramAccount } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, asc, eq, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { PersonService } from '../../src/person/service/person.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { ScheduleService } from '../../src/schedule/service/schedule.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { SignupService } from '../../src/signup/service/signup.service.ts';
import { CoreTestLayer, seedGame } from '../../src/testing.ts';

const gameWith = Effect.fn('test.gameWith')(function* (slug: string, capacityMax: number, players: number) {
    const telegramAccountService = yield* TelegramAccountService;
    const db = yield* DbService;
    const { communityId, sessionId } = yield* seedGame(slug, capacityMax);
    const people: PersonIdType[] = [];

    for (let index = 0; index < players; index += 1) {
        const personId = yield* telegramAccountService.syncMember(
            communityId,
            { id: BigInt(70_000 + index + capacityMax * 100), firstName: `Roster ${index}` },
            MembershipStatusEnum.ACTIVE
        );
        yield* db.insert(signup).values({ sessionId, personId, status: SignupStatusEnum.IN });
        people.push(personId);
    }

    return { communityId, sessionId, people, change: { communityId, sessionId, actorPersonId: null } };
});

const statusOf = Effect.fn('test.statusOf')(function* (sessionId: SessionIdType) {
    const db = yield* DbService;

    return yield* db
        .select({ personId: signup.personId, status: signup.status, isGuest: signup.isGuest, hostId: signup.guestOfPersonId })
        .from(signup)
        .where(eq(signup.sessionId, sessionId))
        .orderBy(asc(signup.createdAt));
});

layer(CoreTestLayer, { timeout: 60_000 })('roster changes by an admin', it => {
    it.effect('adds guests of a host into the limit as one-game people without Telegram, waitlisting over it', () =>
        recordTelegram(function* () {
            const signupService = yield* SignupService;
            const personService = yield* PersonService;
            const db = yield* DbService;
            const { communityId, sessionId, people, change } = yield* gameWith('roster-guests', 4, 2);
            const host = requiredId(people[0]);
            const added = yield* signupService.addGuests(change, { hostPersonId: host, count: 3, name: null });
            const named = yield* signupService.addGuests(change, { hostPersonId: null, count: 1, name: 'Friend Ivan' });
            const outsider = yield* signupService
                .addGuests(change, { hostPersonId: testId.person('00000000-0000-7000-8000-000000000000'), count: 1, name: null })
                .pipe(Effect.exit);
            const accounts = yield* db
                .select()
                .from(telegramAccount)
                .where(
                    inArray(
                        telegramAccount.personId,
                        [...added, ...named].map(({ personId }) => personId)
                    )
                );

            expect(added.map(({ status }) => status)).toEqual(['in', 'in', 'waitlisted']);
            expect(named.map(({ status }) => status)).toEqual(['waitlisted']);
            const remaining = yield* statusOf(sessionId);
            expect(remaining.filter(({ isGuest }) => isGuest).map(({ hostId }) => hostId)).toEqual([host, host, host, null]);
            expect(accounts).toEqual([]);
            expect(Exit.isFailure(outsider)).toBe(true);
            expect(
                yield* personService.belongTo(
                    communityId,
                    added.map(({ personId }) => personId)
                )
            ).toBe(false);
        })
    );

    it.effect('queues admin signups with guests and promotes everyone when the limit is removed', () =>
        recordTelegram(function* () {
            const scheduleService = yield* ScheduleService;
            const signupService = yield* SignupService;
            const telegramAccountService = yield* TelegramAccountService;
            const sessionService = yield* SessionService;

            const { communityId, sessionId, people, change } = yield* gameWith('roster-unlimited', 1, 1);
            const player = yield* telegramAccountService.syncMember(
                communityId,
                { id: 88_001n, firstName: 'North' },
                MembershipStatusEnum.ACTIVE
            );
            const joined = yield* signupService.join(change, [player]);
            expect(joined).toEqual({ joined: [], waiting: [player] });
            yield* signupService.addGuests(change, { hostPersonId: requiredId(people[0]), count: 1, name: null });
            const game = yield* sessionService.require(communityId, sessionId);
            yield* scheduleService.update({ before: game, patch: { capacityMax: null }, timezone: 'Europe/Vienna', actorPersonId: null });
            const remaining = yield* statusOf(sessionId);
            expect(remaining.map(row => row.status)).toEqual(['in', 'in', 'in']);
        })
    );

    it.effect('removes a host with or without the guests and promotes the earliest waiting with events and audit', () =>
        recordTelegram(function* () {
            const signupService = yield* SignupService;
            const db = yield* DbService;
            const { sessionId, people, change } = yield* gameWith('roster-remove', 3, 3);
            const host = requiredId(people[0]);
            const second = requiredId(people[1]);
            const third = requiredId(people[2]);
            const guests = yield* signupService.addGuests(change, { hostPersonId: host, count: 2, name: null });
            const alone = yield* signupService.remove(change, { personId: second, withGuests: false, isNoShow: true });
            const removed = yield* signupService.remove(change, { personId: host, withGuests: true, isNoShow: false });
            const events = yield* db
                .select({ toStatus: signupEvent.toStatus })
                .from(signupEvent)
                .innerJoin(signup, eq(signup.id, signupEvent.signupId))
                .where(and(eq(signup.sessionId, sessionId), eq(signup.personId, requiredId(guests[0]?.personId))));
            const audits = yield* db.select({ action: auditLog.action }).from(auditLog).where(eq(auditLog.entityId, sessionId));
            const rejoined = yield* signupService.join(change, [host, third]);

            expect(guests.map(({ status }) => status)).toEqual(['waitlisted', 'waitlisted']);
            expect(alone.promoted.map(({ personId }) => personId)).toEqual([guests[0]?.personId]);
            expect(removed.removed).toHaveLength(3);
            expect(removed.promoted).toEqual([]);
            expect(events.map(({ toStatus }) => toStatus)).toEqual(['waitlisted', 'in', 'out']);
            expect(audits.map(({ action }) => action)).toEqual(['session.create', 'signup.guest', 'signup.no_show', 'signup.remove']);
            expect(rejoined).toEqual({ joined: [host], waiting: [] });
        })
    );
});
