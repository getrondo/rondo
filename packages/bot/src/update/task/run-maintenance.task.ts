import { addMillis, PollClosureService, ScheduleService } from '@rondo/core';
import { DbService, gameOffer, processedUpdate, assistantMessage } from '@rondo/db';
import { count, and, isNull, gte, gt, lt, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { ApprovalService } from '../../approval/service/approval.service.ts';
import { DecisionOutcomeService } from '../../approval/service/decision-outcome.service.ts';
import { AdminNoticeService } from '../../notice/service/admin-notice.service.ts';
import { RecordPostService } from '../../record/service/record-post.service.ts';
import { maxAttempts } from '../constant/max-attempts.constant.ts';

const dayMs = 24 * 60 * 60_000;

const closePollsMs = 20_000;

const isDone = <Value, Failure, Requirements>(name: string, step: Effect.Effect<Value, Failure, Requirements>) =>
    step.pipe(
        Effect.as(true),
        Effect.catchCause(cause => Effect.logError('maintenance_step_failed', failureDetails(cause), { step: name }).pipe(Effect.as(false)))
    );

export const runMaintenance = Effect.fn('Bot.runMaintenance')(function* (now: Date) {
    const db = yield* DbService;
    const pollClosureService = yield* PollClosureService;
    const scheduleService = yield* ScheduleService;
    const { offerClosure } = yield* ApprovalService;
    const { tellExpired, removeOldTexts } = yield* DecisionOutcomeService;
    const { notifyOwnersOfFailure } = yield* AdminNoticeService;
    const { repairPosts } = yield* RecordPostService;

    const droppedUpdates = Effect.gen(function* () {
        const [row] = yield* db
            .select({ dropped: count() })
            .from(processedUpdate)
            .where(
                and(
                    isNull(processedUpdate.doneAt),
                    gte(processedUpdate.attempts, maxAttempts),
                    gt(processedUpdate.at, addMillis(now, -dayMs))
                )
            );

        return row?.dropped ?? 0;
    });

    const closePolls = Effect.gen(function* () {
        const left = yield* pollClosureService.closeFinished(closePollsMs);

        yield* Effect.all(
            Array.from(left, sessionId => offerClosure(sessionId, false)),
            { concurrency: 1, discard: true }
        );
    });

    const before = yield* Effect.all(
        [isDone('expiry of proposals', tellExpired(now)), isDone('removal of proposal texts', removeOldTexts(now))],
        { concurrency: 1 }
    );
    const games = yield* scheduleService
        .finishPast(now)
        .pipe(
            Effect.catchCause(cause =>
                Effect.logError('game_finish_failed', failureDetails(cause), { now }).pipe(Effect.as({ finished: 0, failed: 1 }))
            )
        );
    const after = yield* Effect.all(
        [
            isDone('close of polls', closePolls),
            isDone(
                'notice of dropped updates',
                droppedUpdates.pipe(Effect.flatMap(dropped => notifyOwnersOfFailure('ownerDroppedUpdates', dropped, now)))
            ),
            isDone('removal of expired game offers', db.delete(gameOffer).where(lt(gameOffer.startsAt, addMillis(now, -85 * dayMs)))),
            isDone('removal of updates', db.delete(processedUpdate).where(lt(processedUpdate.at, addMillis(now, -7 * dayMs)))),
            isDone(
                'removal of the assistant history',
                db.delete(assistantMessage).where(lt(assistantMessage.at, addMillis(now, -30 * dayMs)))
            ),
            isDone('refresh of statistics', db.execute(sql`select analytics.refresh_all()`))
        ],
        { concurrency: 1 }
    );
    const failed = games.failed + [...before, ...after].filter(done => !done).length;

    yield* notifyOwnersOfFailure('ownerMaintenanceFailed', failed, now);
    yield* isDone('repair of posts', repairPosts(now));

    return { finished: games.finished, failed };
});
