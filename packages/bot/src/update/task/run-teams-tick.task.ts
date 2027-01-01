import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { TeamScheduleService } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { DecisionOutcomeService } from '../../approval/service/decision-outcome.service.ts';
import { offerUsualGames } from '../../game/handler/offer-usual-games.handler.ts';
import { AdminNoticeService } from '../../notice/service/admin-notice.service.ts';
import { SignupDeliveryService } from '../../notice/service/signup-delivery.service.ts';
import { RecordPostService } from '../../record/service/record-post.service.ts';
import { proposeTeamsFor } from '../../team/handler/propose-teams-for.handler.ts';
import { TeamNoticeService } from '../../team/service/team-notice.service.ts';

export const runTeamsTick = Effect.fn('Bot.runTeamsTick')(function* (now: Date) {
    const teamScheduleService = yield* TeamScheduleService;
    const { tellExpired } = yield* DecisionOutcomeService;
    const { notifyOwnersOfFailure } = yield* AdminNoticeService;
    const { repairPosts, offerPosts } = yield* RecordPostService;
    const { notifyRosterChange } = yield* TeamNoticeService;
    const { tick } = yield* SignupDeliveryService;
    const teamsTick = Effect.gen(function* () {
        const games = yield* teamScheduleService.gamesNearStart(now);

        if (!isNotEmptyArray(games)) {
            return { games: 0, proposed: 0, noticed: 0, failed: 0 };
        }

        const outcomes = yield* Effect.all(
            Array.from(games, game =>
                proposeTeamsFor(game, now).pipe(
                    Effect.catchCause(cause =>
                        Effect.logError('team_proposal_failed', failureDetails(cause), { sessionId: game.id }).pipe(Effect.as('failed'))
                    )
                )
            ),
            { concurrency: 1 }
        );
        const pending = yield* teamScheduleService.pendingNotices(games.map(game => game.id));
        const notices = yield* Effect.all(
            Array.from(pending, ({ sessionId }) =>
                notifyRosterChange(sessionId, now).pipe(
                    Effect.catchCause(cause =>
                        Effect.logError('team_notice_failed', failureDetails(cause), { sessionId }).pipe(Effect.as(null))
                    )
                )
            ),
            { concurrency: 1 }
        );
        const proposed = outcomes.filter(outcome => outcome === 'proposed').length;
        const noticed = notices.filter(isSent => isSent === true).length;
        const failed = outcomes.filter(outcome => outcome === 'failed').length + notices.filter(isSent => !isDefined(isSent)).length;
        return { games: games.length, proposed, noticed, failed };
    });

    return yield* tellExpired(now).pipe(
        Effect.catchCause(cause => Effect.logError('approval_expiry_notification_failed', failureDetails(cause), { now })),
        Effect.andThen(
            offerPosts(now).pipe(Effect.catchCause(cause => Effect.logError('record_offer_failed', failureDetails(cause), { now })))
        ),
        Effect.andThen(offerUsualGames(now).pipe(Effect.catchCause(cause => Effect.logError('game_offers_failed', failureDetails(cause))))),
        Effect.andThen(tick(now).pipe(Effect.catchCause(cause => Effect.logError('signup_tick_failed', failureDetails(cause))))),
        Effect.andThen(teamsTick),
        Effect.tap(({ failed }) => notifyOwnersOfFailure('ownerTeamsFailed', failed, now)),
        Effect.tapCause(() => notifyOwnersOfFailure('ownerTeamsFailed', 1, now)),
        Effect.tap(() =>
            repairPosts(now).pipe(Effect.catchCause(cause => Effect.logError('record_repair_failed', failureDetails(cause), { now })))
        )
    );
});
