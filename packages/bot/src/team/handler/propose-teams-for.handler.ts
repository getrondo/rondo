import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    TeamScheduleService,
    formatSessionLabel,
    TeamPreferenceService,
    TeamDraftService,
    TeamInputService,
    minimumPlayers
} from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Option from 'effect/Option';

import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { TeamNoticeService } from '../service/team-notice.service.ts';
import { TeamPublishService } from '../service/team-publish.service.ts';
import { TeamViewService } from '../service/team-view.service.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { SessionIdType, CommunityIdType } from '@rondo/contracts';

const hourMinutes = 60;

const hourMs = hourMinutes * 60_000;

interface Game {
    readonly id: SessionIdType;
    readonly communityId: CommunityIdType;
    readonly startsAt: Date;
}

export const proposeTeamsFor = Effect.fn('Bot.proposeTeamsFor')(function* (game: Game, now: Date) {
    const teamScheduleService = yield* TeamScheduleService;
    const teamPreferenceService = yield* TeamPreferenceService;
    const teamDraftService = yield* TeamDraftService;
    const teamInputService = yield* TeamInputService;
    const { adminUsers, sendScreen } = yield* TeamNoticeService;
    const { loadView } = yield* TeamViewService;
    const { loadOverview } = yield* TeamPublishService;

    const settings = yield* teamPreferenceService.settings(game.communityId);
    const hour = Math.floor(now.getTime() / hourMs) * hourMs;
    const isDue = game.startsAt.getTime() - hour < (settings.leadMinutes + hourMinutes) * 60_000 && now < game.startsAt;
    const existing = yield* teamDraftService.load(game.id).pipe(Effect.catchTag('ActionFailedError', () => Effect.succeed(null)));

    if (
        !isDue ||
        !isDefined(existing) ||
        (yield* teamScheduleService.hasStoredTeams(game.id)) ||
        (Option.isSome(existing) && !(yield* teamScheduleService.canPropose(game.id, now)))
    ) {
        return 'skipped';
    }

    const inputs = yield* teamInputService
        .load(game.communityId, game.id)
        .pipe(
            Effect.catchTag('ActionFailedError', error =>
                error.failure.code === 'session_not_found' ? Effect.succeed(null) : Effect.fail(error)
            )
        );
    if (!isDefined(inputs)) {
        return 'skipped';
    }

    const admins = yield* adminUsers(game.communityId, now);

    if (!isNotEmptyArray(admins)) {
        return 'skipped';
    }

    if (inputs.players.length < minimumPlayers) {
        if (yield* teamScheduleService.claimFewNotice(game.communityId, game.id)) {
            yield* Effect.all(
                Array.from(admins, admin =>
                    sendScreen(admin, {
                        text: teamsText(admin.locale, 'few', {
                            label: escapeHtml(formatSessionLabel(admin.locale, inputs.game)),
                            count: inputs.players.length
                        }),
                        keyboard: []
                    })
                ),
                { concurrency: 1, discard: true }
            );
        }

        return 'few';
    }

    yield* Option.isNone(existing) ? teamDraftService.create(inputs, null) : teamDraftService.prepareProposal(inputs, existing.value);

    if (!(yield* teamScheduleService.claimProposal(game.id, now))) {
        return 'skipped';
    }

    let isReached = false;
    const noteDelivery = Effect.onExit((exit: Exit.Exit<boolean>) => {
        const heard = Exit.isSuccess(exit) ? exit.value : Exit.hasInterrupts(exit);
        if (isReached || !heard) {
            return Effect.void;
        }

        isReached = true;
        return teamScheduleService
            .recordProposalReached(game.communityId, game.id, now)
            .pipe(
                Effect.catchCause(cause => Effect.logError('team_delivery_record_failed', failureDetails(cause), { sessionId: game.id }))
            );
    });
    const send = Effect.gen(function* () {
        yield* Effect.all(
            Array.from(admins, admin =>
                loadView(admin, game.id, { offerLevels: true }).pipe(
                    Effect.flatMap(view => loadOverview(admin, view)),
                    Effect.flatMap(screen => sendScreen(admin, screen).pipe(noteDelivery)),
                    Effect.catchCause(cause =>
                        Effect.logError('team_proposal_display_failed', failureDetails(cause), { sessionId: game.id })
                    )
                )
            ),
            { concurrency: 1, discard: true }
        );

        return isReached ? 'proposed' : 'skipped';
    });

    return yield* send.pipe(
        Effect.onExit(() => (isReached ? Effect.void : teamScheduleService.releaseProposal(game.id).pipe(Effect.orDie)))
    );
});
