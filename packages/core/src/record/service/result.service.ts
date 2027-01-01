import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type ActivityIdType, type SessionIdType, type CommunityIdType, type PersonIdType, SessionStatusEnum } from '@rondo/contracts';
import { DbService, rating, team, ratingEvent, RatingModelEnum } from '@rondo/db';
import { and, asc, eq, inArray, ne, gt, isNotNull, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { PublishClaimService } from '../../lineup/service/publish-claim.service.ts';
import { SquadService } from '../../lineup/service/squad.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { SignupService } from '../../signup/service/signup.service.ts';
import { tierLevels } from '../constant/tier-levels.constant.ts';
import { unknownRating } from '../constant/unknown-rating.constant.ts';
import { rateResult } from '../util/rate-result.util.ts';

const seededSigma = 5;

const correctionMs = 12 * 60 * 60_000;

export class ResultService extends Context.Service<ResultService>()('@rondo/core/ResultService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const signupService = yield* SignupService;
        const squadService = yield* SquadService;
        const gamePostService = yield* GamePostService;
        const publishClaimService = yield* PublishClaimService;
        const sessionService = yield* SessionService;
        const auditService = yield* AuditService;

        const ratingsOf = Effect.fn('ResultService.ratingsOf')(function* (activityId: ActivityIdType, personIds: readonly PersonIdType[]) {
            const ratings = isNotEmptyArray(personIds)
                ? yield* db
                      .select()
                      .from(rating)
                      .where(and(eq(rating.activityId, activityId), inArray(rating.personId, [...personIds])))
                : [];
            const seedOf = new Map(ratings.filter(row => row.model === RatingModelEnum.ORGANIZER_SEED).map(row => [row.personId, row.mu]));
            const learned = new Map(ratings.filter(row => row.model === RatingModelEnum.OPENSKILL_PL).map(row => [row.personId, row]));
            const strengthOf = (personId: PersonIdType) => {
                const known = learned.get(personId);
                const seed = seedOf.get(personId);

                if (isDefined(known)) {
                    return { mu: known.mu, sigma: known.sigma };
                }

                return isDefined(seed) ? { mu: unknownRating.mu + 2 * (seed - tierLevels.normal), sigma: seededSigma } : unknownRating;
            };

            return { seedOf, strengthOf, hasLevels: seedOf.size + learned.size > 0 };
        });

        // Sign-ups that are out after the teams were made, and no-shows an admin marked
        const absentFrom = Effect.fn('ResultService.absentFrom')(function* (sessionId: SessionIdType) {
            return new Set([...(yield* squadService.outAfter(sessionId)), ...(yield* signupService.markedNoShows(sessionId))]);
        });

        const playedSquad = Effect.fn('ResultService.playedSquad')(function* (sessionId: SessionIdType) {
            const members = yield* squadService.forSession(sessionId);
            const gone = yield* absentFrom(sessionId);

            return members.filter(member => !gone.has(member.personId));
        });

        // A result can be taken back only while none of its players has a later rated game
        const isRevertible = Effect.fn('ResultService.isRevertible')(function* (sessionId: SessionIdType) {
            const events = yield* db.select().from(ratingEvent).where(eq(ratingEvent.sessionId, sessionId));
            const later = isNotEmptyArray(events)
                ? yield* db
                      .select({ id: ratingEvent.id })
                      .from(ratingEvent)
                      .where(
                          and(
                              inArray(
                                  ratingEvent.personId,
                                  events.map(event => event.personId)
                              ),
                              ne(ratingEvent.sessionId, sessionId),
                              gt(
                                  ratingEvent.at,
                                  sql`(select max(own.at) from play_private.rating_event own where own.session_id = ${sessionId}::uuid)`
                              )
                          )
                      )
                      .limit(1)
                : [];

            return { events, isRevertible: !isNotEmptyArray(later) };
        });

        const hasResult = Effect.fn('ResultService.hasResult')(function* (sessionId: SessionIdType) {
            const ranked = yield* db
                .select({ id: team.id })
                .from(team)
                .where(and(eq(team.sessionId, sessionId), isNotNull(team.rank)))
                .limit(1);
            const rated = yield* db.select({ id: ratingEvent.id }).from(ratingEvent).where(eq(ratingEvent.sessionId, sessionId)).limit(1);

            return isNotEmptyArray([...ranked, ...rated]);
        });

        // Changes whenever a result is recorded, corrected or cleared
        const mark = Effect.fn('ResultService.mark')(function* (sessionId: SessionIdType) {
            const ranks = yield* db.select({ rank: team.rank }).from(team).where(eq(team.sessionId, sessionId)).orderBy(asc(team.ordinal));
            const events = yield* db
                .select({ id: ratingEvent.id })
                .from(ratingEvent)
                .where(eq(ratingEvent.sessionId, sessionId))
                .orderBy(asc(ratingEvent.id));

            return JSON.stringify([ranks.filter(row => isDefined(row.rank)), events]);
        });

        const revertResult = Effect.fn('ResultService.revertResult')(function* (sessionId: SessionIdType, isSameEvening: boolean) {
            const { events, isRevertible: canRevert } = yield* isRevertible(sessionId);

            if (!isSameEvening || !canRevert) {
                return yield* ActionFailedError.make({ failure: { code: 'result_recorded' } });
            }

            for (const event of events) {
                yield* db
                    .update(rating)
                    .set({ mu: event.muBefore, sigma: event.sigmaBefore, games: sql`greatest(${rating.games} - 1, 0)` })
                    .where(
                        and(eq(rating.personId, event.personId), eq(rating.activityId, event.activityId), eq(rating.model, event.model))
                    );
            }

            yield* db.delete(ratingEvent).where(eq(ratingEvent.sessionId, sessionId));

            return events.length;
        });

        const clear = Effect.fn('ResultService.clear')(function* (sessionId: SessionIdType) {
            yield* revertResult(sessionId, true);
            yield* db.update(team).set({ rank: null }).where(eq(team.sessionId, sessionId));
            yield* gamePostService.markStale(sessionId);
        });

        const record = Effect.fn('ResultService.record')(function* (input: {
            readonly communityId: CommunityIdType;
            readonly sessionId: SessionIdType;
            readonly winner: number | null;
            readonly actorPersonId: PersonIdType | null;
            readonly now: Date;
            readonly squad?: string | null;
        }) {
            return yield* db.withCommunityLock(
                { id: input.communityId },
                Effect.gen(function* () {
                    const target = yield* sessionService.require(input.communityId, input.sessionId);
                    const members = yield* playedSquad(input.sessionId);
                    const teams = (yield* db
                        .select()
                        .from(team)
                        .where(eq(team.sessionId, input.sessionId))
                        .orderBy(asc(team.ordinal))).filter(entry => members.some(member => member.ordinal === entry.ordinal));

                    if (target.status === SessionStatusEnum.CANCELLED || target.status === SessionStatusEnum.MOVED) {
                        return yield* ActionFailedError.make({ failure: { code: 'game_over' } });
                    }

                    if (yield* publishClaimService.isPublishing(input.sessionId)) {
                        return yield* ActionFailedError.make({ failure: { code: 'publish_busy' } });
                    }

                    if (isDefined(input.squad) && input.squad !== (yield* squadService.fingerprint(input.sessionId))) {
                        return yield* ActionFailedError.make({ failure: { code: 'squad_changed' } });
                    }

                    if (input.now.getTime() < target.startsAt.getTime()) {
                        return yield* ActionFailedError.make({ failure: { code: 'game_not_started' } });
                    }

                    if (!isNotEmptyArray(teams)) {
                        return yield* ActionFailedError.make({ failure: { code: 'no_teams' } });
                    }

                    if (isDefined(input.winner) && !teams.some(entry => entry.ordinal === input.winner)) {
                        return yield* ActionFailedError.make({ failure: { code: 'team_not_found' } });
                    }

                    const ranks = teams.map(entry => (!isDefined(input.winner) || entry.ordinal === input.winner ? 1 : 2));
                    const recorded = yield* db
                        .select({ personId: ratingEvent.personId })
                        .from(ratingEvent)
                        .where(eq(ratingEvent.sessionId, input.sessionId));
                    const isCorrection = teams.some(entry => isDefined(entry.rank)) || isNotEmptyArray(recorded);
                    // The same winner is recounted when who played changed since it was rated
                    const players = members.filter(member => !member.isGuest);
                    const isSameRoster =
                        players.length === recorded.length &&
                        players.every(member => recorded.some(row => row.personId === member.personId));

                    if (isCorrection && isSameRoster && teams.every((entry, index) => entry.rank === ranks[index])) {
                        return { ranks, isCorrection: false };
                    }

                    if (isCorrection) {
                        yield* revertResult(input.sessionId, input.now.getTime() <= target.startsAt.getTime() + correctionMs);
                    }

                    for (const [index, entry] of teams.entries()) {
                        yield* db.update(team).set({ rank: ranks[index] }).where(eq(team.id, entry.id));
                    }

                    yield* gamePostService.markStale(input.sessionId);

                    const activityId = yield* sessionService.requireActivityId(input.communityId, input.sessionId);
                    const { strengthOf } = yield* ratingsOf(
                        activityId,
                        members.map(member => member.personId)
                    );
                    const rosters = teams.map(entry => members.filter(member => member.ordinal === entry.ordinal));
                    const rated = rateResult(
                        rosters.map(roster => roster.map(member => strengthOf(member.personId))),
                        ranks
                    );

                    for (const [index, roster] of rosters.entries()) {
                        for (const [position, member] of roster.entries()) {
                            const before = strengthOf(member.personId);
                            const after = rated[index]?.[position] ?? before;

                            if (!member.isGuest) {
                                yield* db
                                    .insert(rating)
                                    .values({
                                        personId: member.personId,
                                        activityId,
                                        model: RatingModelEnum.OPENSKILL_PL,
                                        mu: after.mu,
                                        sigma: after.sigma,
                                        games: 1
                                    })
                                    .onConflictDoUpdate({
                                        target: [rating.personId, rating.activityId, rating.model],
                                        set: { mu: after.mu, sigma: after.sigma, games: sql`${rating.games} + 1` }
                                    });
                                yield* db.insert(ratingEvent).values({
                                    personId: member.personId,
                                    activityId,
                                    model: RatingModelEnum.OPENSKILL_PL,
                                    sessionId: input.sessionId,
                                    muBefore: before.mu,
                                    muAfter: after.mu,
                                    sigmaBefore: before.sigma,
                                    sigmaAfter: after.sigma
                                });
                            }
                        }
                    }

                    yield* auditService.record({
                        communityId: input.communityId,
                        actorPersonId: input.actorPersonId,
                        action: 'teams.result',
                        entityType: 'session',
                        entityId: input.sessionId,
                        diff: { winner: input.winner, isCorrection }
                    });

                    return { ranks, isCorrection };
                })
            );
        });

        return { ratingsOf, absentFrom, isRevertible, hasResult, mark, clear, record };
    })
}) {
    static readonly layer = Layer.effect(ResultService, ResultService.make);
}
