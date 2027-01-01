import { layer, expect } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { type CommunityIdType, AliasResolutionEnum, RecordSourceEnum, SessionStatusEnum, VenueKindEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import {
    DbService,
    extraction,
    community,
    session,
    personAlias,
    person,
    attendance,
    teamMember,
    priceRule,
    fixture,
    squad,
    venue,
    activity,
    telegramAuthor,
    teamColor,
    team
} from '@rondo/db';
import { eq, count, countDistinct, and, sql } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { DuplicateVenueNameError } from '../../src/import/error/duplicate-venue-name.error.ts';
import { ImportService } from '../../src/import/service/import.service.ts';
import { assemblePlan } from '../../src/plan/util/assemble-plan.util.ts';
import { extractAll } from '../../src/plan/util/extract-all.util.ts';
import { testConfig } from '../@generic/constant/test-config.constant.ts';
import { ImportTestLayer } from '../@generic/layer/import-test.layer.ts';
import { message } from '../@generic/util/message.util.ts';

const messages = [
    message(1, '2025-05-04T18:00:00Z', {
        text: undefined,
        poll: { question: 'Понедельник, 5 мая, 19.00 North. 18 чел', answers: ['+', '-'] }
    }),
    message(2, '2025-05-05T15:00:00Z', 'Составы на сегодня, North:\n🟢Я, Иван, Пётр вратарь\n🔵Олег, Семён, Павел\nПо 10 евро на поле'),
    message(3, '2025-05-08T18:00:00Z', { text: undefined, poll: { question: 'Пятница, 9 мая, 19.30 Park', answers: ['+', '-'] } }),
    message(4, '2025-05-09T10:00:00Z', 'Сегодня отмена, дождь'),
    message(5, '2025-05-12T10:00:00Z', 'TFC- Alpha 6:4')
];

const plan = assemblePlan(extractAll(messages, testConfig), '2025-06-30');

const loadedCommunity = Effect.fn('test.loadedCommunity')(function* (slug: string) {
    const db = yield* DbService;
    const [row] = yield* db.select().from(community).where(eq(community.slug, slug));

    return requiredId(row?.id);
});

const total = (rows: readonly { value: number }[]) => rows[0]?.value ?? 0;

const countsOf = Effect.fn('test.countsOf')(function* (communityId: CommunityIdType) {
    const db = yield* DbService;

    const sessionsRows = yield* db.select({ value: count() }).from(session).where(eq(session.communityId, communityId));
    const aliasesRows = yield* db.select({ value: count() }).from(personAlias).where(eq(personAlias.communityId, communityId));
    const allPeopleRows = yield* db.select({ value: count() }).from(person);
    const peopleRows = yield* db
        .select({ value: countDistinct(personAlias.personId) })
        .from(personAlias)
        .where(eq(personAlias.communityId, communityId));
    const attendancesRows = yield* db
        .select({ value: count() })
        .from(attendance)
        .innerJoin(session, eq(session.id, attendance.sessionId))
        .where(eq(session.communityId, communityId));
    const teamMembersRows = yield* db
        .select({ value: count() })
        .from(teamMember)
        .innerJoin(session, eq(session.id, teamMember.sessionId))
        .where(eq(session.communityId, communityId));
    const priceRulesRows = yield* db.select({ value: count() }).from(priceRule).where(eq(priceRule.communityId, communityId));
    const fixturesRows = yield* db
        .select({ value: count() })
        .from(fixture)
        .innerJoin(squad, eq(squad.id, fixture.squadId))
        .where(eq(squad.communityId, communityId));
    return {
        sessions: total(sessionsRows),
        aliases: total(aliasesRows),
        allPeople: total(allPeopleRows),
        people: total(peopleRows),
        attendances: total(attendancesRows),
        teamMembers: total(teamMembersRows),
        priceRules: total(priceRulesRows),
        fixtures: total(fixturesRows)
    };
});

layer(ImportTestLayer, { timeout: 60_000 })('loading an import plan', it => {
    it.effect('writes sessions, teams, attendance, aliases, prices and fixtures', () =>
        Effect.gen(function* () {
            const importService = yield* ImportService;

            const config = { ...testConfig, slug: 'writes-fc' };
            const stats = yield* importService.loadPlan(config, plan, { fileSha256: 'sha', allowRemoval: true });
            const db = yield* DbService;
            const communityId = yield* loadedCommunity(config.slug);
            const cancelled = yield* db
                .select()
                .from(session)
                .where(and(eq(session.communityId, communityId), eq(session.status, SessionStatusEnum.CANCELLED)));

            expect(stats).toMatchObject({ sessions: 2, teams: 2, entries: 6, aliases: 6, priceRules: 1, fixtures: 1 });
            expect(cancelled.map(row => row.cancelReason)).toEqual(['weather']);
            const storedCounts = yield* countsOf(communityId);
            expect(storedCounts).toMatchObject({ attendances: 6, teamMembers: 6, priceRules: 1, fixtures: 1 });
        })
    );

    it.effect('rolls back the entire import when writing provenance fails', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const importService = yield* ImportService;
            const config = { ...testConfig, slug: 'rollback-fc' };
            const before = yield* db.$count(person);
            const failure = yield* Effect.acquireUseRelease(
                db.execute(sql`alter table ${extraction} add constraint reject_import check (false) not valid`),
                () => Effect.flip(importService.loadPlan(config, plan, { fileSha256: 'sha' })),
                () => db.execute(sql`alter table ${extraction} drop constraint reject_import`).pipe(Effect.orDie)
            );
            const communities = yield* db.$count(community, eq(community.slug, config.slug));
            const people = yield* db.$count(person);

            expect(failure._tag).toBe('EffectDrizzleQueryError');
            expect(failure).toHaveProperty('query', expect.stringContaining('insert into "ingest"."extraction"'));
            expect(communities).toBe(0);
            expect(people).toBe(before);
        })
    );

    it.effect('keeps curated aliases, venues and bot sessions when the same export is loaded again', () =>
        Effect.gen(function* () {
            const importService = yield* ImportService;
            const db = yield* DbService;
            const config = { ...testConfig, slug: 'idempotent-fc' };

            yield* importService.loadPlan(config, plan, { fileSha256: 'sha', allowRemoval: true });
            const communityId = yield* loadedCommunity(config.slug);
            const [curated] = yield* db
                .insert(person)
                .values({ displayName: 'Curated', source: RecordSourceEnum.MANUAL })
                .returning({ id: person.id });
            const curatedId = requiredId(curated?.id);
            yield* db
                .update(personAlias)
                .set({ resolution: AliasResolutionEnum.CONFIRMED, personId: curatedId })
                .where(and(eq(personAlias.communityId, communityId), eq(personAlias.aliasNorm, 'иван')));
            yield* db.insert(venue).values({ communityId, name: 'Manual Pitch' });
            yield* db
                .update(venue)
                .set({ district: 5, address: 'Edited' })
                .where(and(eq(venue.communityId, communityId), eq(venue.name, 'North Arena')));
            const [activityRow] = yield* db.select().from(activity).where(eq(activity.communityId, communityId));
            yield* db.insert(session).values({
                communityId,
                activityId: requiredId(activityRow?.id),
                localDate: '2025-07-01',
                startsAt: DateTime.toDate(DateTime.makeUnsafe('2025-07-01T17:00:00Z')),
                source: RecordSourceEnum.BOT
            });
            const before = yield* countsOf(communityId);

            yield* importService.loadPlan(config, plan, { fileSha256: 'sha', allowRemoval: true });
            const [alias] = yield* db
                .select()
                .from(personAlias)
                .where(and(eq(personAlias.communityId, communityId), eq(personAlias.aliasNorm, 'иван')));
            const venues = yield* db.select().from(venue).where(eq(venue.communityId, communityId));
            const botSessions = yield* db
                .select()
                .from(session)
                .where(and(eq(session.communityId, communityId), eq(session.source, RecordSourceEnum.BOT)));

            expect(alias).toMatchObject({ resolution: 'confirmed', personId: curatedId });
            expect(venues.map(row => row.name).toSorted()).toEqual(['Manual Pitch', 'North Arena', 'Park Field']);
            expect(venues.find(row => row.name === 'North Arena')).toMatchObject({ district: 5, address: 'Edited' });
            expect(botSessions.map(row => [row.venueId, row.localDate])).toEqual([[null, '2025-07-01']]);
            const reimportedCounts = yield* countsOf(communityId);
            expect(reimportedCounts).toEqual(before);
        })
    );

    it.effect('loads a plan that has only polls', () =>
        Effect.gen(function* () {
            const importService = yield* ImportService;

            const pollOnly = assemblePlan(
                extractAll(messages.filter(entry => isDefined(entry.poll)).slice(0, 1), testConfig),
                '2025-06-30'
            );
            const stats = yield* importService.loadPlan({ ...testConfig, slug: 'poll-only-fc' }, pollOnly, {
                fileSha256: 'sha',
                allowRemoval: true
            });

            expect(stats).toMatchObject({ sessions: 1, teams: 0, entries: 0, aliases: 0, priceRules: 0, fixtures: 0 });
        })
    );
    it.effect('links an organizer author once a later run has the self alias', () =>
        Effect.gen(function* () {
            const importService = yield* ImportService;
            const db = yield* DbService;
            const config = { ...testConfig, slug: 'late-self-fc' };
            const withoutSelf = assemblePlan(
                extractAll(
                    [
                        message(
                            2,
                            '2025-05-05T15:00:00Z',
                            'Составы на сегодня, North:\n🟢Иван, Пётр вратарь\n🔵Олег, Семён, Павел\nПо 10 евро на поле'
                        ),
                        message(5, '2025-05-12T10:00:00Z', 'TFC- Alpha 6:4')
                    ],
                    config
                ),
                '2025-06-30'
            );

            yield* importService.loadPlan(config, withoutSelf, { fileSha256: 'sha', allowRemoval: true });
            const communityId = yield* loadedCommunity(config.slug);
            const authorOf = () =>
                db
                    .select()
                    .from(telegramAuthor)
                    .where(and(eq(telegramAuthor.communityId, communityId), eq(telegramAuthor.displayName, 'Org')));
            const [early] = yield* authorOf();

            yield* importService.loadPlan(config, plan, { fileSha256: 'sha', allowRemoval: true });
            const [late] = yield* authorOf();

            expect(early?.personId).toBeNull();
            expect(isDefined(late?.personId)).toBe(true);
        })
    );

    it.effect('maps 💷 and 🔴 to the one red colour even when the config still calls 💷 orange', () =>
        Effect.gen(function* () {
            const importService = yield* ImportService;

            const config = {
                ...testConfig,
                slug: 'money-red-fc',
                teamColors: [
                    { emoji: '💷', name: 'orange' },
                    { emoji: '🔴', name: 'red' },
                    { emoji: '🔵', name: 'blue' }
                ]
            };
            const squads = [
                message(1, '2025-05-04T18:00:00Z', {
                    text: undefined,
                    poll: { question: 'Понедельник, 5 мая, 19.00 North. 18 чел', answers: ['+', '-'] }
                }),
                message(2, '2025-05-05T15:00:00Z', 'Составы на сегодня, North:\n💷Я, Иван, Пётр\n🔵Олег, Семён, Павел'),
                message(3, '2025-05-11T18:00:00Z', {
                    text: undefined,
                    poll: { question: 'Понедельник, 12 мая, 19.00 North. 18 чел', answers: ['+', '-'] }
                }),
                message(4, '2025-05-12T15:00:00Z', 'Составы на сегодня, North:\n🔴Я, Иван, Пётр\n🔵Олег, Семён, Павел')
            ];
            yield* importService.loadPlan(config, assemblePlan(extractAll(squads, config), '2025-06-30'), {
                fileSha256: 'sha',
                allowRemoval: true
            });
            yield* importService.loadPlan(config, assemblePlan(extractAll(squads, config), '2025-06-30'), {
                fileSha256: 'sha',
                allowRemoval: true
            });
            const db = yield* DbService;
            const communityId = yield* loadedCommunity(config.slug);
            const colours = yield* db.select().from(teamColor).where(eq(teamColor.communityId, communityId));
            const teams = yield* db
                .select({ ordinal: team.ordinal, colorId: team.colorId })
                .from(team)
                .innerJoin(session, eq(session.id, team.sessionId))
                .where(eq(session.communityId, communityId));
            const red = colours.find(row => row.name === 'red')?.id;

            expect(colours.map(row => row.name).toSorted()).toEqual(['blue', 'red']);
            expect(teams.filter(row => row.ordinal === 1).map(row => row.colorId)).toEqual([red, red]);
            expect(teams.every(row => isDefined(row.colorId))).toBe(true);
        })
    );

    it.effect('rejects a config with duplicate venue names', () =>
        Effect.gen(function* () {
            const importService = yield* ImportService;

            const config = {
                ...testConfig,
                slug: 'duplicate-venue-fc',
                venues: [
                    { key: 'north', name: 'Same Name', kind: VenueKindEnum.TRAINING, patterns: [] },
                    { key: 'park', name: 'Same Name', kind: VenueKindEnum.TRAINING, patterns: [] }
                ]
            };
            const error = yield* Effect.flip(importService.loadPlan(config, plan, { fileSha256: 'sha', allowRemoval: true }));

            expect(error).toBeInstanceOf(DuplicateVenueNameError);
            expect(error).toMatchObject({ venueName: 'Same Name', keys: ['north', 'park'] });
        })
    );
});
