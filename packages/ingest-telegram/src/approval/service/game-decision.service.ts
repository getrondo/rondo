import { isDefined, isEmptyArray } from '@rnw-community/shared';
import { type GameDecisionRowSchema, SessionStatusEnum } from '@rondo/contracts';
import { RosterService } from '@rondo/core';
import { DbService, session, community, activity, sessionChange } from '@rondo/db';
import { sql, eq, and } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

type GameDecision = typeof GameDecisionRowSchema.Type;

interface GameDecisions {
    readonly slug: string;
    readonly decisions: readonly GameDecision[];
    readonly decidedAt: Date;
}

export class GameDecisionService extends Context.Service<GameDecisionService>()('@rondo/ingest-telegram/GameDecisionService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const rosterService = yield* RosterService;

        const decidedGames = Effect.fn('GameDecisionService.decidedGames')(function* (slug: string, { date, sport }: GameDecision) {
            return yield* db
                .select({
                    id: session.id,
                    status: session.status,
                    hasSquad: sql<boolean>`exists (
                select 1 from play.lineup_entry named where named.session_id = ${session.id} and named.team_ordinal > 0
            )`,
                    isDecided: sql<boolean>`exists (
                select 1 from scheduling.session_change change
                where change.session_id = ${session.id} and change.diff ->> 'decision' = ${session.status}::text
            )`
                })
                .from(session)
                .innerJoin(community, eq(community.id, session.communityId))
                .innerJoin(activity, eq(activity.id, session.activityId))
                .where(and(eq(community.slug, slug), eq(session.localDate, date), eq(activity.sport, sport)));
        });

        const loadGameDecisions = Effect.fn('GameDecisionService.loadGameDecisions')(function* ({
            slug,
            decisions,
            decidedAt
        }: GameDecisions) {
            return yield* db.withCommunityLock(
                { slug },
                Effect.gen(function* () {
                    const missing: string[] = [];
                    const ambiguous: string[] = [];
                    let changed = 0;

                    for (const decision of decisions) {
                        const { status } = decision;
                        const [game, ...others] = yield* decidedGames(slug, decision);

                        if (!isDefined(game) || !isEmptyArray(others)) {
                            (isDefined(game) ? ambiguous : missing).push(`${decision.date}|${decision.sport}`);
                        } else if (game.status !== status || !game.isDecided) {
                            yield* db
                                .update(session)
                                .set({
                                    status,
                                    reviewReason: null,
                                    cancelReason:
                                        status === SessionStatusEnum.PLAYED ? null : sql`coalesce(${session.cancelReason}, 'organizer')`
                                })
                                .where(eq(session.id, game.id));
                            yield* db.insert(sessionChange).values({ sessionId: game.id, at: decidedAt, diff: { decision: status } });
                            yield* rosterService.sync(status === SessionStatusEnum.CANCELLED || game.hasSquad ? [game.id] : []);
                            changed += 1;
                        }
                    }

                    return { decisions: decisions.length, changed, missing, ambiguous };
                })
            );
        });

        const compareGameDecisions = Effect.fn('GameDecisionService.compareGameDecisions')(function* (
            slug: string,
            decisions: readonly GameDecision[]
        ) {
            let kept = 0;

            for (const decision of decisions) {
                const [game, ...others] = yield* decidedGames(slug, decision);
                if (isEmptyArray(others) && game?.status === decision.status && game.isDecided) {
                    kept += 1;
                }
            }
            return { decisions: decisions.length, kept };
        });

        return { loadGameDecisions, compareGameDecisions };
    })
}) {
    static readonly layer = Layer.effect(GameDecisionService, GameDecisionService.make);
}
