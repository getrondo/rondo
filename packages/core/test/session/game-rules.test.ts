import { expect, layer } from '@effect/vitest';
import { DrawRuleEnum, RecordSourceEnum, SportEnum, VenueKindEnum, WinRuleEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { activity, DbService, session, team, venue } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { GameRulesService } from '../../src/session/service/game-rules.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { CoreTestLayer, seedCommunity, seedConfig } from '../../src/testing.ts';

const nextGame = new Date('2026-12-10T18:00Z');

layer(CoreTestLayer, { timeout: 60_000 })('football booking history', it => {
    it.effect('uses the saved teams when a game changes from two teams to three after a rule edit', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const sessions = yield* SessionService;
            const rules = yield* GameRulesService;
            const { communityId, venueIdByName } = yield* seedCommunity(seedConfig('history-teams'));
            const venueId = requiredId(venueIdByName.get('Park Field'));
            const base = { communityId, venueId, localTime: '19:00', timezone: 'Europe/Vienna', actorPersonId: null, title: null };
            const sessionId = yield* sessions.create({
                ...base,
                localDate: '2026-12-01',
                capacityMax: 18,
                settings: { duration: 90, minutes: 9, goalLimit: 3, winRule: WinRuleEnum.TWO_IN_A_ROW, drawRule: DrawRuleEnum.PENALTIES }
            });
            const game = yield* sessions.require(communityId, sessionId);
            yield* db.insert(team).values([1, 2].map(ordinal => ({ sessionId, ordinal })));
            yield* rules.setRules({ game, teamCount: 2, patch: { minutes: 40 }, actorPersonId: null });
            const query = { ...base, localDate: '2026-12-10' };
            const twoTeams = yield* rules.defaults(query);
            expect(twoTeams).toMatchObject({ minutes: 7, twoMinutes: 40 });
            yield* db.insert(team).values({ sessionId, ordinal: 3 });
            const threeTeams = yield* rules.defaults(query);
            expect(threeTeams).toMatchObject({ minutes: 9, twoMinutes: null });
        })
    );

    it.effect('rolls back a newly created game when its rules cannot be saved', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const sessions = yield* SessionService;
            const { communityId } = yield* seedCommunity(seedConfig('history-rollback'));
            const result = yield* Effect.exit(
                sessions.create({
                    communityId,
                    venueId: null,
                    localDate: '2026-12-01',
                    localTime: '19:00',
                    timezone: 'Europe/Vienna',
                    actorPersonId: null,
                    title: null,
                    capacityMax: 15,
                    settings: { duration: 90, minutes: 0, goalLimit: 3, winRule: WinRuleEnum.ROUND_ROBIN, drawRule: DrawRuleEnum.PENALTIES }
                })
            );
            expect(result._tag).toBe('Failure');
            const stored = yield* db.select().from(session).where(eq(session.communityId, communityId));
            expect(stored).toEqual([]);
        })
    );

    it.effect('skips unknown imported limits and other sports while remembering an explicit unlimited booking', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const sessions = yield* SessionService;
            const rules = yield* GameRulesService;
            const { communityId, venueIdByName } = yield* seedCommunity(seedConfig('history-sport'));
            const venueId = requiredId(venueIdByName.get('Park Field'));
            const base = { communityId, venueId, localTime: '19:00', timezone: 'Europe/Vienna', actorPersonId: null, title: null };
            const query = { communityId, venueId, fields: 1, startsAt: nextGame };
            yield* sessions.create({ ...base, localDate: '2026-12-01', capacityMax: 18 });
            const imported = yield* sessions.create({ ...base, localDate: '2026-12-02', capacityMax: null });
            yield* db.update(session).set({ source: RecordSourceEnum.IMPORT }).where(eq(session.id, imported));
            const known = yield* rules.sizeForFields(query);
            expect(known).toEqual({ places: 18, minimum: 10 });

            const [other] = yield* db.insert(activity).values({ communityId, sport: SportEnum.BASKETBALL, name: 'Basketball' }).returning();
            const game = yield* sessions.create({
                ...base,
                localDate: '2026-12-03',
                capacityMax: 12,
                fieldsPlanned: 2,
                settings: { duration: 60, minutes: 12, goalLimit: 4, winRule: WinRuleEnum.ROUND_ROBIN, drawRule: DrawRuleEnum.PENALTIES }
            });
            yield* db
                .update(session)
                .set({ activityId: requiredId(other?.id) })
                .where(eq(session.id, game));
            const afterBasketball = yield* rules.defaults({ ...base, localDate: '2026-12-10' });
            expect(afterBasketball).toMatchObject({ fields: 1, duration: 90, minutes: 7 });
            const twoFields = yield* rules.sizeForFields({ ...query, fields: 2 });
            expect(twoFields).toEqual({ places: 36, minimum: 20 });
            yield* sessions.create({ ...base, localDate: '2026-12-04', capacityMax: null });
            const unlimited = yield* rules.sizeForFields(query);
            expect(unlimited).toEqual({ places: null, minimum: 10 });
            yield* db.update(venue).set({ kind: VenueKindEnum.LEAGUE }).where(eq(venue.id, venueId));
            yield* sessions.create({ ...base, localDate: '2026-12-05', capacityMax: 28, fieldsPlanned: 2 });
            const afterLeague = yield* rules.defaults({ ...base, localDate: '2026-12-10' });
            expect(afterLeague).toMatchObject({ fields: 1 });
        })
    );
});
