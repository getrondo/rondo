import { isDefined } from '@rnw-community/shared';
import {
    DrawRuleEnum,
    RecordSourceEnum,
    SessionStatusEnum,
    VenueKindEnum,
    WinRuleEnum,
    type GameSettingsSchema,
    type PersonIdType
} from '@rondo/contracts';
import { activity, DbService, gameRules, session, team, venue } from '@rondo/db';
import { and, desc, eq, isNotNull, lt, ne, notInArray, or, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Predicate from 'effect/Predicate';

import { footballSession } from '../constant/football-session.constant.ts';
import { gameDurationMinutes } from '../constant/game-duration-minutes.constant.ts';
import { durationOf } from '../util/duration-of.util.ts';
import { instantOf } from '../util/instant-of.util.ts';
import { minimumOf } from '../util/minimum-of.util.ts';
import { shorterMatches } from '../util/shorter-matches.util.ts';

import type { CreateSessionInputInterface } from '../interface/create-session-input.interface.ts';
import type { SessionPatchInterface } from '../interface/session-patch.interface.ts';
import type { SessionViewInterface } from '../interface/session-view.interface.ts';
import type { GameRulesType } from '@rondo/board';

type Settings = typeof GameSettingsSchema.Type;
const standard = { minutes: 7, goalLimit: 2, drawRule: DrawRuleEnum.PLAYERS_DECIDE, winRule: WinRuleEnum.WINNER_STAYS };
const earlierGames = (communityId: SessionViewInterface['communityId'], startsAt: Date) =>
    and(
        eq(session.communityId, communityId),
        lt(session.startsAt, startsAt),
        notInArray(session.status, [SessionStatusEnum.CANCELLED, SessionStatusEnum.MOVED, SessionStatusEnum.DRAFT])
    );

export class GameRulesService extends Context.Service<GameRulesService>()('@rondo/core/GameRulesService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const defaults = Effect.fn('GameRulesService.defaults')(function* (
            input: Pick<CreateSessionInputInterface, 'communityId' | 'venueId' | 'localDate' | 'localTime' | 'timezone'>
        ) {
            const earlier = and(
                earlierGames(input.communityId, instantOf(input.localDate, input.localTime, input.timezone)),
                eq(venue.kind, VenueKindEnum.TRAINING)
            );
            const gap = sql`abs(extract(epoch from ((${session.startsAt} at time zone ${input.timezone})::time - ${input.localTime}::time)))`;
            const priority = sql`case when ${session.venueId} = ${input.venueId}::uuid then
                case when least(${gap},86400-${gap})<=3600 then 0 else 1 end else 2 end`;
            const order = [priority, desc(session.startsAt), desc(session.id)];
            const [last] = yield* db
                .select({ startsAt: session.startsAt, endsAt: session.endsAt, fields: session.fieldsPlanned })
                .from(session)
                .innerJoin(activity, footballSession)
                .innerJoin(venue, eq(venue.id, session.venueId))
                .where(earlier)
                .orderBy(...order)
                .limit(1);
            const two = sql<boolean>`coalesce(nullif((select count(*) from ${team} where ${team.sessionId} = ${session.id}), 0),
                ${gameRules.teamCount}, 0) = 2`;
            const history = yield* db
                .selectDistinctOn([two], { rules: gameRules, two })
                .from(session)
                .innerJoin(activity, footballSession)
                .innerJoin(venue, eq(venue.id, session.venueId))
                .innerJoin(gameRules, eq(session.id, gameRules.sessionId))
                .where(earlier)
                .orderBy(two, ...order);
            const regular = history.find(row => !row.two)?.rules ?? standard;
            const single = history.find(row => row.two)?.rules;
            const duration = isDefined(last) ? durationOf(last) : gameDurationMinutes;

            const settings = {
                minutes: regular.minutes,
                goalLimit: regular.goalLimit,
                winRule: regular.winRule,
                drawRule: regular.drawRule,
                twoMinutes: single?.twoMinutes ?? null,
                twoGoalLimit: single?.twoGoalLimit ?? null,
                duration: duration >= 20 && duration <= 600 ? duration : gameDurationMinutes,
                fields: last?.fields === 2 ? 2 : 1
            };
            return { ...settings, ...shorterMatches(settings, settings.duration) };
        });

        const sizeForFields = Effect.fn('GameRulesService.sizeForFields')(function* (input: {
            readonly communityId: SessionViewInterface['communityId'];
            readonly venueId: SessionViewInterface['venueId'];
            readonly fields: number;
            readonly startsAt: Date;
        }) {
            const { fields, venueId } = input;
            const [last] = yield* db
                .select({ minimum: session.capacityMin, places: session.capacityMax, fields: session.fieldsPlanned })
                .from(session)
                .innerJoin(activity, footballSession)
                .where(
                    and(
                        earlierGames(input.communityId, input.startsAt),
                        sql`${session.venueId} = ${venueId}::uuid`,
                        or(ne(session.source, RecordSourceEnum.IMPORT), isNotNull(session.capacityMax)),
                        sql`coalesce(${session.fieldsPlanned},1) in (${fields},${fields === 2 ? 1 : fields})`
                    )
                )
                .orderBy(desc(sql`coalesce(${session.fieldsPlanned},1)=${fields}`), desc(session.startsAt))
                .limit(1);
            if (isDefined(last) && fields === 2 && (last.fields ?? 1) === 1) {
                const places = isDefined(last.places) ? Math.min(99, last.places * fields) : null;
                return { places, minimum: Math.min(99, minimumOf(last.minimum, last.places, 1) * fields) };
            }
            const places = isDefined(last) ? last.places : fields * 15;
            return { places, minimum: minimumOf(last?.minimum, places, fields) };
        });

        const capacityForUpdate = Effect.fn('GameRulesService.capacityForUpdate')(function* (
            game: SessionViewInterface,
            patch: SessionPatchInterface,
            timezone: string
        ) {
            const fields = patch.fieldsPlanned;
            if (game.customCapacity || !isDefined(fields)) {
                return { capacityMin: minimumOf(game.capacityMin, game.capacityMax, fields), capacityMax: game.capacityMax };
            }
            const startsAt =
                isDefined(patch.localDate) || isDefined(patch.localTime)
                    ? instantOf(patch.localDate ?? game.localDate, patch.localTime ?? game.localTime, timezone)
                    : game.startsAt;
            const size = yield* sizeForFields({
                communityId: game.communityId,
                venueId: Predicate.isUndefined(patch.venueId) ? game.venueId : patch.venueId,
                startsAt,
                fields
            });
            return { capacityMin: size.minimum, capacityMax: size.places };
        });

        const shortenMatches = Effect.fn('GameRulesService.shortenMatches')(function* (
            sessionId: SessionViewInterface['id'],
            duration: number,
            actorPersonId: PersonIdType | null
        ) {
            const [current] = yield* db
                .select({ minutes: gameRules.minutes, twoMinutes: gameRules.twoMinutes })
                .from(gameRules)
                .where(eq(gameRules.sessionId, sessionId))
                .for('update');
            const change = isDefined(current) ? shorterMatches(current, duration) : null;
            if (!isDefined(change)) {
                return null;
            }
            yield* db
                .update(gameRules)
                .set({ ...change, updatedBy: actorPersonId })
                .where(eq(gameRules.sessionId, sessionId));
            return change;
        });

        const settingsOf = Effect.fn('GameRulesService.settingsOf')(function* (game: SessionViewInterface, teamCount: number) {
            const [own] = yield* db.select().from(gameRules).where(eq(gameRules.sessionId, game.id));
            const { minutes, goalLimit, winRule, drawRule } = own ?? standard;
            return {
                minutes: teamCount === 2 ? (own?.twoMinutes ?? durationOf(game)) : minutes,
                goalLimit: teamCount === 2 ? (own?.twoGoalLimit ?? null) : goalLimit,
                winRule,
                drawRule,
                duration: durationOf(game),
                twoMinutes: own?.twoMinutes ?? null
            } satisfies Settings;
        });
        const rulesOf = Effect.fn('GameRulesService.rulesOf')(function* (game: SessionViewInterface, teamCount: number) {
            const { minutes, goalLimit, winRule, drawRule } = yield* settingsOf(game, teamCount);
            return {
                minutes,
                goalLimit,
                winRule,
                drawRule,
                fieldCount: teamCount >= 4 && (game.fieldsPlanned ?? 1) >= 2 ? 2 : 1
            } satisfies GameRulesType;
        });

        const setRules = Effect.fn('GameRulesService.setRules')(function* (input: {
            readonly game: Pick<SessionViewInterface, 'id' | 'communityId' | 'fieldsPlanned'>;
            readonly teamCount: number | null;
            readonly actorPersonId: PersonIdType | null;
            readonly patch: Partial<Omit<Settings, 'duration'>>;
        }) {
            const { game, teamCount, actorPersonId, patch } = input;
            const { minutes, goalLimit, winRule, drawRule, twoMinutes, twoGoalLimit } = patch;
            // Only update the columns chosen in this tap. Other admins may be editing different rules.
            const values = {
                teamCount,
                fieldCount: game.fieldsPlanned === 2 && (teamCount ?? 0) >= 4 ? 2 : 1,
                updatedBy: actorPersonId,
                ...(isDefined(winRule) ? { winRule } : {}),
                ...(isDefined(drawRule) ? { drawRule } : {}),
                ...(teamCount === 2
                    ? { twoMinutes: Predicate.isNotUndefined(twoMinutes) ? twoMinutes : minutes, twoGoalLimit: goalLimit }
                    : {
                          ...(isDefined(minutes) ? { minutes } : {}),
                          ...(Predicate.isNotUndefined(goalLimit) ? { goalLimit } : {}),
                          twoMinutes,
                          twoGoalLimit
                      })
            };
            yield* db
                .insert(gameRules)
                .values({ ...standard, ...values, communityId: game.communityId, sessionId: game.id })
                .onConflictDoUpdate({ target: gameRules.sessionId, set: values });
        });

        return { defaults, rulesOf, settingsOf, setRules, sizeForFields, capacityForUpdate, shortenMatches };
    })
}) {
    static readonly layer = Layer.effect(GameRulesService, GameRulesService.make);
}
