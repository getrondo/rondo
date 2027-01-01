import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { type TeamColorIdType, type CommunityIdType, type CommunitySettingsSchema, RecordSourceEnum } from '@rondo/contracts';
import { teamBadges } from '@rondo/core';
import {
    requireStored,
    DbService,
    fixture,
    priceRule,
    community,
    activity,
    venue,
    teamColor,
    competition,
    squad,
    opponent,
    CompetitionKindEnum,
    FixtureStatusEnum,
    PriceScopeEnum
} from '@rondo/db';
import { and, eq, sql, inArray } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { lookupId } from '../util/lookup-id.util.ts';

import type { LoadContextInterface } from '../interface/load-context.interface.ts';
import type { ReferenceIdsInterface } from '../interface/reference-ids.interface.ts';

// A bib emoji such as 💷 is its colour (red): one row per colour, whatever an older config calls it
const colourOf = (emoji: string, name: string): string =>
    teamBadges.find(badge => badge.badge === emoji || badge.aliases.some(alias => alias === emoji))?.colour ?? name;

export class CommunityRepository extends Context.Service<CommunityRepository>()('@rondo/ingest-telegram/CommunityRepository', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const purgePreviousImport = Effect.fn('CommunityRepository.purgePreviousImport')(function* (communityId: CommunityIdType) {
            yield* db
                .delete(fixture)
                .where(
                    and(
                        eq(fixture.source, RecordSourceEnum.IMPORT),
                        sql`${fixture.squadId} in (select id from league.squad where community_id = ${communityId})`
                    )
                );
            yield* db.delete(priceRule).where(and(eq(priceRule.communityId, communityId), eq(priceRule.note, 'import')));
        });

        const upsertCommunity = Effect.fn('CommunityRepository.upsertCommunity')(function* (
            config: typeof CommunitySettingsSchema.fields.ingest.schema.Type
        ) {
            const [row] = yield* db
                .insert(community)
                .values({ slug: config.slug, name: config.name, timezone: config.timeZone, settings: { ingest: config } })
                .onConflictDoUpdate({
                    target: community.slug,
                    set: {
                        name: config.name,
                        timezone: config.timeZone,
                        settings: sql`${community.settings} || jsonb_build_object('ingest', ${JSON.stringify(config)}::jsonb)`
                    }
                })
                .returning({ id: community.id });

            return yield* requireStored(row?.id);
        });

        const upsertReference = Effect.fn('CommunityRepository.upsertReference')(function* ({
            communityId,
            config,
            plan
        }: LoadContextInterface) {
            const sports = [...new Set(plan.sessions.map(planned => planned.sport))];

            if (isNotEmptyArray(sports)) {
                yield* db
                    .insert(activity)
                    .values(sports.map(sport => ({ communityId, sport, name: sport })))
                    .onConflictDoNothing();
            }

            const activities = yield* db.select().from(activity).where(eq(activity.communityId, communityId));

            const venues = isNotEmptyArray(config.venues)
                ? yield* db
                      .insert(venue)
                      .values(
                          config.venues.map(configured => ({
                              communityId,
                              name: configured.name,
                              kind: configured.kind,
                              district: configured.district,
                              lat: configured.lat,
                              lng: configured.lng,
                              indoor: configured.indoor,
                              transit: configured.transit
                          }))
                      )
                      .onConflictDoUpdate({
                          target: [venue.communityId, venue.name],
                          set: {
                              district: sql`coalesce(${venue.district}, excluded.district)`,
                              lat: sql`coalesce(${venue.lat}, excluded.lat)`,
                              lng: sql`coalesce(${venue.lng}, excluded.lng)`,
                              indoor: sql`coalesce(${venue.indoor}, excluded.indoor)`,
                              transit: sql`coalesce(${venue.transit}, excluded.transit)`
                          }
                      })
                      .returning({ id: venue.id, name: venue.name })
                : [];
            const venueIdByKey = new Map(
                config.venues.map(configured => [configured.key, venues.find(row => row.name === configured.name)?.id])
            );

            if (isNotEmptyArray(config.teamColors)) {
                yield* db
                    .insert(teamColor)
                    .values(config.teamColors.map(color => ({ communityId, name: colourOf(color.emoji, color.name), emoji: color.emoji })))
                    .onConflictDoNothing();
            }

            const colors = yield* db.select().from(teamColor).where(eq(teamColor.communityId, communityId));
            const byColour = new Map(colors.map(row => [colourOf(row.emoji ?? '', row.name), row.id]));

            return {
                activityIdBySport: new Map(activities.map(row => [row.sport, row.id])),
                venueIdByKey,
                colorIdByEmoji: new Map([
                    ...colors.map((row): [string, TeamColorIdType] => [row.emoji ?? '', row.id]),
                    ...config.teamColors.flatMap((color): [string, TeamColorIdType][] => {
                        const id = byColour.get(colourOf(color.emoji, color.name));

                        return isDefined(id) ? [[color.emoji, id]] : [];
                    })
                ])
            } satisfies ReferenceIdsInterface;
        });

        const insertPriceRules = Effect.fn('CommunityRepository.insertPriceRules')(function* (
            { communityId, plan }: LoadContextInterface,
            venueIdByKey: ReferenceIdsInterface['venueIdByKey']
        ) {
            if (isNotEmptyArray(plan.prices)) {
                yield* db.insert(priceRule).values(
                    plan.prices.map(price => ({
                        communityId,
                        scope: isDefined(price.venueKey) ? PriceScopeEnum.VENUE : PriceScopeEnum.COMMUNITY,
                        scopeId: lookupId(venueIdByKey, price.venueKey),
                        appliesTo: price.appliesTo,
                        amountCents: price.amountCents,
                        valid: `[${price.from},${price.to ?? ''})`,
                        note: 'import'
                    }))
                );
            }
        });

        const insertCompetitions = Effect.fn('CommunityRepository.insertCompetitions')(function* ({
            communityId,
            plan
        }: LoadContextInterface) {
            const competitionKeys = [
                ...new Map(
                    plan.fixtures.filter(item => isDefined(item.competition)).map(item => [`${item.competition}|${item.season}`, item])
                ).values()
            ];

            if (isNotEmptyArray(competitionKeys)) {
                yield* db
                    .insert(competition)
                    .values(
                        competitionKeys.map(item => ({
                            communityId,
                            name: item.competition ?? '',
                            season: item.season,
                            kind: CompetitionKindEnum.LEAGUE,
                            level: item.competition
                        }))
                    )
                    .onConflictDoNothing();
            }
        });

        const insertMoneyAndLeague = Effect.fn('CommunityRepository.insertMoneyAndLeague')(function* (
            context: LoadContextInterface,
            venueIdByKey: ReferenceIdsInterface['venueIdByKey']
        ) {
            const { communityId, plan } = context;

            yield* insertPriceRules(context, venueIdByKey);

            const squadNames = [...new Set(plan.fixtures.map(item => item.squadName))];
            const opponentNames = [...new Set(plan.fixtures.map(item => item.opponent))];

            if (!isNotEmptyArray(squadNames)) {
                return 0;
            }

            yield* db
                .insert(squad)
                .values(squadNames.map(name => ({ communityId, name })))
                .onConflictDoNothing();
            yield* db
                .insert(opponent)
                .values(opponentNames.map(name => ({ communityId, name })))
                .onConflictDoNothing();
            yield* insertCompetitions(context);

            const competitions = yield* db.select().from(competition).where(eq(competition.communityId, communityId));
            const squads = yield* db.select().from(squad).where(eq(squad.communityId, communityId));
            const opponents = yield* db
                .select()
                .from(opponent)
                .where(and(eq(opponent.communityId, communityId), inArray(opponent.name, opponentNames)));

            const fixtures = yield* Effect.all(
                Array.from(plan.fixtures, item =>
                    Effect.map(
                        requireStored(opponents.find(row => row.name === item.opponent)?.id),
                        (opponentId): typeof fixture.$inferInsert => ({
                            competitionId: competitions.find(row => row.name === item.competition && row.season === item.season)?.id,
                            squadId: squads.find(row => row.name === item.squadName)?.id,
                            opponentId,
                            playedOn: item.localDate,
                            home: item.home,
                            goalsFor: item.goalsFor,
                            goalsAgainst: item.goalsAgainst,
                            status: FixtureStatusEnum.PLAYED,
                            source: RecordSourceEnum.IMPORT
                        })
                    )
                ),
                { concurrency: 1 }
            );
            yield* db.insert(fixture).values(fixtures);

            return plan.fixtures.length;
        });

        return { upsertCommunity, purgePreviousImport, upsertReference, insertMoneyAndLeague };
    })
}) {
    static readonly layer = Layer.effect(CommunityRepository, CommunityRepository.make);
}
