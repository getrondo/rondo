import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type CommunityIdType, type PersonIdType, CommunitySettingsSchema, type BadgeColourEnum } from '@rondo/contracts';
import { DbService, community, homeColour, person, rating, RatingModelEnum } from '@rondo/db';
import { and, eq, isNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';

import { AuditService } from '../../audit/service/audit.service.ts';
import { tierLevels } from '../../record/constant/tier-levels.constant.ts';
import { SessionService } from '../../session/service/session.service.ts';

import type { TeamSettingsInterface } from '../interface/team-settings.interface.ts';

const decodeSettings = Schema.decodeUnknownEffect(CommunitySettingsSchema.mapFields(Struct.pick(['teams'])));

export class TeamPreferenceService extends Context.Service<TeamPreferenceService>()('@rondo/core/TeamPreferenceService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const sessionService = yield* SessionService;
        const auditService = yield* AuditService;

        const settings = Effect.fn('TeamPreferenceService.settings')(function* (communityId: CommunityIdType) {
            const [row] = yield* db.select({ settings: community.settings }).from(community).where(eq(community.id, communityId));
            const teams = isDefined(row)
                ? yield* decodeSettings(row.settings).pipe(
                      Effect.map(value => value.teams),
                      Effect.catch(() => Effect.logWarning('community_teams_invalid', { communityId }).pipe(Effect.as(null)))
                  )
                : null;

            return {
                leadMinutes: teams?.leadMinutes ?? 60,
                showHandles: teams?.showHandles ?? false
            } satisfies TeamSettingsInterface;
        });

        const setSeedRating = Effect.fn('TeamPreferenceService.setSeedRating')(
            function* (
                input: {
                    readonly personId: PersonIdType;
                    readonly communityId: CommunityIdType;
                    readonly actorPersonId: PersonIdType | null;
                } & ({ readonly tier: keyof typeof tierLevels } | { readonly level: number })
            ) {
                const level = 'level' in input ? input.level : tierLevels[input.tier];
                const activityId = yield* sessionService.footballActivity(input.communityId);
                yield* db
                    .insert(rating)
                    .values({ personId: input.personId, activityId, model: RatingModelEnum.ORGANIZER_SEED, mu: level, sigma: 0 })
                    .onConflictDoUpdate({ target: [rating.personId, rating.activityId, rating.model], set: { mu: level } });
                yield* db
                    .delete(rating)
                    .where(
                        and(
                            eq(rating.personId, input.personId),
                            eq(rating.activityId, activityId),
                            eq(rating.model, RatingModelEnum.OPENSKILL_PL)
                        )
                    );
                yield* auditService.record({
                    communityId: input.communityId,
                    actorPersonId: input.actorPersonId,
                    action: 'rating.seed',
                    entityType: 'person',
                    entityId: input.personId
                });
            },
            work => db.transaction(() => work)
        );

        const setHomeColour = Effect.fn('TeamPreferenceService.setHomeColour')(function* (input: {
            readonly personId: PersonIdType;
            readonly communityId: CommunityIdType;
            readonly colour: BadgeColourEnum | null;
            readonly actorPersonId: PersonIdType | null;
        }) {
            const { personId, colour } = input;
            const activityId = yield* sessionService.footballActivity(input.communityId);

            if (isDefined(colour)) {
                yield* db.transaction(() =>
                    Effect.gen(function* () {
                        // An erasure running at the same time waits or is seen: an erased person gets no colour
                        const active = yield* db
                            .select({ id: person.id })
                            .from(person)
                            .where(and(eq(person.id, personId), isNull(person.anonymizedAt)))
                            .for('share');

                        if (isNotEmptyArray(active)) {
                            yield* db
                                .insert(homeColour)
                                .values({ personId, activityId, colour })
                                .onConflictDoUpdate({ target: [homeColour.personId, homeColour.activityId], set: { colour } });
                        }
                    })
                );
            } else {
                yield* db.delete(homeColour).where(and(eq(homeColour.personId, personId), eq(homeColour.activityId, activityId)));
            }

            yield* auditService.record({
                communityId: input.communityId,
                actorPersonId: input.actorPersonId,
                action: 'player.home_colour',
                entityType: 'person',
                entityId: personId
            });
        });

        return { settings, setSeedRating, setHomeColour };
    })
}) {
    static readonly layer = Layer.effect(TeamPreferenceService, TeamPreferenceService.make);
}
