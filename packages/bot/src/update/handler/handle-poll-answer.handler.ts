import { isDefined, isEmptyArray } from '@rnw-community/shared';
import { NoticeService, PollAudienceService, VoteService, CommunityService, SessionService, TeamDraftService, isClosed } from '@rondo/core';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { toTelegramUser } from '../../@generic/mapper/to-telegram-user.mapper.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { TeamNoticeService } from '../../team/service/team-notice.service.ts';
import { UpdateLeaseService } from '../service/update-lease.service.ts';

import type { processedUpdate } from '@rondo/db';
import type { TelegramUpdateType } from '@rondo/telegram';

type PollAnswer = Extract<TelegramUpdateType, { readonly poll_answer: unknown }>['poll_answer'];

export const handlePollAnswer = Effect.fn('Bot.handlePollAnswer')(function* (
    answer: PollAnswer,
    { updateId, promotedPersonIds }: Pick<typeof processedUpdate.$inferSelect, 'updateId' | 'promotedPersonIds'>
) {
    const { claimPromotion } = yield* UpdateLeaseService;
    const { notifyRosterChange } = yield* TeamNoticeService;
    const teamDraftService = yield* TeamDraftService;

    const noticeService = yield* NoticeService;
    const pollAudienceService = yield* PollAudienceService;
    const voteService = yield* VoteService;
    const communityService = yield* CommunityService;
    const sessionService = yield* SessionService;

    if (!isDefined(answer.user)) {
        return;
    }

    const outcome = yield* isDefined(promotedPersonIds)
        ? voteService.resumePromotion(answer.poll_id, promotedPersonIds)
        : voteService.applyAnswer({
              updateId,
              pollId: answer.poll_id,
              user: toTelegramUser(answer.user),
              optionIds: answer.option_ids
          });

    if (Option.isNone(outcome)) {
        return;
    }

    const { sessionId, promoted } = outcome.value;
    const now = yield* DateTime.nowAsDate;
    // Once the mention is claimed, a retry can only refresh the player list
    yield* teamDraftService.markRosterChanged(sessionId, now);

    if (!isEmptyArray(promoted)) {
        const target = yield* sessionService.get(sessionId);
        if (Option.isNone(target) || isClosed(target.value.status)) {
            return;
        }

        const fallback = yield* communityService.mainGroupOf(target.value.communityId);
        const groups = yield* pollAudienceService.noticeTargets(sessionId, Option.toArray(fallback), []);
        const locale = yield* communityService.groupLocaleOf(target.value.communityId);
        if (yield* claimPromotion(updateId)) {
            yield* Effect.all(
                Array.from(groups, group =>
                    noticeService.notifyPromoted({ target: target.value, promoted, group, locale }).pipe(
                        Effect.tapCause(cause =>
                            Effect.logWarning('promotion_notice_failed', failureDetails(cause), { sessionId: target.value.id })
                        ),
                        Effect.ignore
                    )
                ),
                { concurrency: 1, discard: true }
            );
        }
    }

    yield* notifyRosterChange(sessionId, now).pipe(
        Effect.catchCause(cause => Effect.logError('team_change_delivery_failed', failureDetails(cause), { sessionId }))
    );
});
