import { expect, layer } from '@effect/vitest';
import {
    type PersonIdType,
    AliasResolutionEnum,
    BadgeColourEnum,
    MembershipStatusEnum,
    RecordSourceEnum,
    SignupStatusEnum
} from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, homeColour, lineupEntry, person, personAlias, signup, telegramAccount } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { PersonMergeService } from '../../src/person/service/person-merge.service.ts';
import { PersonService } from '../../src/person/service/person.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { ScheduleService } from '../../src/schedule/service/schedule.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { SeatService } from '../../src/signup/service/seat.service.ts';
import { VoteService } from '../../src/signup/service/vote.service.ts';
import { TeamPreferenceService } from '../../src/team/service/team-preference.service.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { seedAliases } from '../@generic/util/seed-aliases.util.ts';

const firstJoined = new Date('2026-11-01T00:00:00Z');
const nextJoined = new Date('2026-11-02T00:00:00Z');
layer(CoreTestLayer, { timeout: 60_000 })('alias merges', it => {
    it.effect('merges two accounts of one player and refuses when both are in one game', () =>
        recordTelegram(function* () {
            const teamPreferenceService = yield* TeamPreferenceService;
            const telegramAccountService = yield* TelegramAccountService;
            const personMergeService = yield* PersonMergeService;
            const personService = yield* PersonService;
            const db = yield* DbService;
            const { communityId, account, organizer, sessionId } = yield* seedAliases('two-accounts-fc', 130n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const second = yield* telegramAccountService.syncMember(
                communityId,
                { id: 139n, firstName: 'Second' },
                MembershipStatusEnum.ACTIVE
            );
            const [inGame] = yield* db
                .select()
                .from(lineupEntry)
                .where(and(eq(lineupEntry.raw, 'Гонзо'), eq(lineupEntry.sessionId, sessionId)));
            const merge = (fromPersonId: PersonIdType, intoPersonId: PersonIdType) =>
                personMergeService.merge({ communityId, fromPersonId, intoPersonId, actorPersonId: null });

            yield* teamPreferenceService.setHomeColour({ communityId, personId: second, colour: BadgeColourEnum.RED, actorPersonId: null });
            yield* teamPreferenceService.setHomeColour({
                communityId,
                personId: account,
                colour: BadgeColourEnum.GREEN,
                actorPersonId: null
            });
            yield* telegramAccountService.setMemories(139n, false);
            yield* merge(second, account);
            const [merged] = yield* db.select().from(person).where(eq(person.id, account));
            expect(merged?.allowMemories).toBe(false);
            const third = yield* telegramAccountService.syncMember(
                communityId,
                { id: 138n, firstName: 'Third' },
                MembershipStatusEnum.ACTIVE
            );
            yield* teamPreferenceService.setHomeColour({ communityId, personId: third, colour: BadgeColourEnum.BLUE, actorPersonId: null });
            const fourth = yield* telegramAccountService.syncMember(
                communityId,
                { id: 137n, firstName: 'Fourth' },
                MembershipStatusEnum.ACTIVE
            );
            yield* merge(third, fourth);
            const colours = yield* db
                .select({ personId: homeColour.personId, colour: homeColour.colour })
                .from(homeColour)
                .where(inArray(homeColour.personId, [second, account, third, fourth]))
                .orderBy(homeColour.colour);
            const accounts = yield* db.select().from(telegramAccount).where(eq(telegramAccount.personId, account));
            const found = yield* personService.search(communityId, 'Tele', 10);
            const conflict = yield* Effect.flip(merge(requiredId(inGame?.personId), organizer));

            expect(colours).toEqual([
                { personId: fourth, colour: 'blue' },
                { personId: account, colour: 'green' }
            ]);
            expect(accounts).toHaveLength(2);
            expect(found).toHaveLength(1);
            expect(conflict._tag).toBe('ActionFailedError');
        })
    );

    it.effect('promotes a player with two accounts once and does not waste a seat', () =>
        recordTelegram(function* () {
            const scheduleService = yield* ScheduleService;
            const seatService = yield* SeatService;
            const voteService = yield* VoteService;
            const telegramAccountService = yield* TelegramAccountService;
            const personMergeService = yield* PersonMergeService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId, account } = yield* seedAliases('promote-fc', 140n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const second = yield* telegramAccountService.syncMember(
                communityId,
                { id: 149n, firstName: 'Second' },
                MembershipStatusEnum.ACTIVE
            );
            yield* personMergeService.merge({ communityId, fromPersonId: second, intoPersonId: account, actorPersonId: null });
            const sessionId = yield* sessionService.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-12-01',
                localTime: '19:00',
                venueId: null,
                capacityMax: 1,
                title: null,
                actorPersonId: null
            });
            const others = yield* Effect.all(
                Array.from([150n, 151n], id =>
                    telegramAccountService.syncMember(communityId, { id, firstName: `P${id}` }, MembershipStatusEnum.ACTIVE)
                ),
                { concurrency: 1 }
            );
            yield* db.insert(signup).values([
                { sessionId, personId: requiredId(others[0]), status: SignupStatusEnum.IN },
                { sessionId, personId: account, status: SignupStatusEnum.WAITLISTED, updatedAt: firstJoined },
                { sessionId, personId: requiredId(others[1]), status: SignupStatusEnum.WAITLISTED, updatedAt: nextJoined }
            ]);
            yield* db.execute(
                `insert into comms.telegram_poll (poll_id, chat_id, message_id, session_id, options) values ('promote', -1, 1, '${sessionId}', '["in","gk","out"]')`
            );
            const target = yield* sessionService.require(communityId, sessionId);
            yield* scheduleService.update({ before: target, patch: { capacityMax: 2 }, timezone: 'Europe/Vienna', actorPersonId: null });
            const afterIncrease = yield* seatService.roster(sessionId);
            expect(afterIncrease.filter(player => player.personId === account).map(player => player.status)).toEqual(['in']);
            expect(afterIncrease.filter(player => Object.is(player.status, 'waitlisted')).map(player => player.personId)).toEqual([
                others[1]
            ]);
            const outcome = yield* voteService.applyAnswer({ pollId: 'promote', user: { id: 150n, firstName: 'P150' }, optionIds: [2] });

            expect(outcome).toMatchObject({ value: { promoted: [{ personId: others[1] }] } });
        })
    );

    it.effect('moves a username to the account that shows it last', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            yield* telegramAccountService.upsert({ id: 160n, firstName: 'Old', username: 'Striker' });
            yield* telegramAccountService.upsert({ id: 161n, firstName: 'New', username: 'striker' });
            const rows = yield* db.select().from(telegramAccount).where(eq(telegramAccount.tgUserId, 160n));
            const [owner] = yield* db.select().from(telegramAccount).where(eq(telegramAccount.tgUserId, 161n));

            expect(rows[0]?.username).toBeNull();
            expect(owner?.username).toBe('striker');
        })
    );

    it.effect('confirms only the nicknames of the merged person and leaves vote links of the other alone', () =>
        recordTelegram(function* () {
            const personMergeService = yield* PersonMergeService;
            const db = yield* DbService;
            const { communityId, account, aliasId } = yield* seedAliases('merge-names-fc', 190n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const byId = (norm: string) => eq(personAlias.id, aliasId(norm));
            const [merged] = yield* db.select().from(personAlias).where(byId('олег'));
            yield* db.update(personAlias).set({ personId: account, resolution: AliasResolutionEnum.VOTE }).where(byId('гонзо'));
            yield* personMergeService.merge({
                communityId,
                fromPersonId: requiredId(merged?.personId),
                intoPersonId: account,
                actorPersonId: null
            });
            const [kept] = yield* db.select().from(personAlias).where(byId('гонзо'));
            const [confirmed] = yield* db.select().from(personAlias).where(byId('олег'));

            expect(kept).toMatchObject({ personId: account, resolution: 'vote' });
            expect(kept?.guestPersonId).not.toBeNull();
            expect(confirmed).toMatchObject({ personId: account, resolution: 'confirmed' });
        })
    );

    it.effect('confirms both nicknames when two players without Telegram are merged', () =>
        recordTelegram(function* () {
            const personMergeService = yield* PersonMergeService;
            const db = yield* DbService;
            const { communityId, aliasId } = yield* seedAliases('merge-guests-fc', 230n, '🟢Я, Гонзо\n🔵Семён');
            const [olegPerson] = yield* db
                .insert(person)
                .values({ displayName: 'Олег', source: RecordSourceEnum.IMPORT })
                .returning({ id: person.id });
            const [oleg] = yield* db
                .insert(personAlias)
                .values({ communityId, personId: olegPerson?.id, guestPersonId: olegPerson?.id, alias: 'Олег', aliasNorm: 'олег' })
                .returning();
            const [gonzo] = yield* db
                .select()
                .from(personAlias)
                .where(eq(personAlias.id, aliasId('гонзо')));
            const survivor = requiredId(gonzo?.personId);
            yield* personMergeService.merge({
                communityId,
                fromPersonId: requiredId(oleg?.personId),
                intoPersonId: survivor,
                actorPersonId: null
            });
            const merged = yield* db.select().from(personAlias).where(eq(personAlias.personId, survivor));

            expect(merged.map(({ aliasNorm, resolution }) => `${aliasNorm} ${resolution}`).toSorted()).toEqual([
                'гонзо confirmed',
                'олег confirmed'
            ]);
            expect(merged.every(({ guestPersonId }) => guestPersonId !== survivor)).toBe(true);
        })
    );
});
