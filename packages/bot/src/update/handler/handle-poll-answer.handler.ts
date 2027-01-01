import { isDefined, isEmptyArray } from '@rnw-community/shared';
import { NoticeService, PollAudienceService, VoteService, CommunityService, SessionService } from '@rondo/core';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { toTelegramUser } from '../../@generic/mapper/to-telegram-user.mapper.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { TeamNoticeService } from '../../team/service/team-notice.service.ts';

import type { TelegramUpdateType } from '@rondo/telegram';

type PollAnswer = Extract<TelegramUpdateType, { readonly poll_answer: unknown }>['poll_answer'];

export const handlePollAnswer = Effect.fn('Bot.handlePollAnswer')(function* (answer: PollAnswer) {
    const { rosterChanged } = yield* TeamNoticeService;

    const noticeService = yield* NoticeService;
    const pollAudienceService = yield* PollAudienceService;
    const voteService = yield* VoteService;
    const communityService = yield* CommunityService;
    const sessionService = yield* SessionService;

    if (!isDefined(answer.user)) {
        return;
    }

    const outcome = yield* voteService.applyAnswer({
        pollId: answer.poll_id,
        user: toTelegramUser(answer.user),
        optionIds: answer.option_ids
    });

    if (Option.isSome(outcome)) {
        const now = yield* DateTime.nowAsDate;
        yield* rosterChanged(outcome.value.sessionId, now).pipe(
            Effect.catchCause(cause =>
                Effect.logError('team_change_record_failed', failureDetails(cause), { sessionId: outcome.value.sessionId })
            )
        );
    }

    if (Option.isNone(outcome) || isEmptyArray(outcome.value.promoted)) {
        return;
    }

    const target = yield* sessionService.get(outcome.value.sessionId);

    if (Option.isNone(target)) {
        return;
    }

    const fallback = yield* communityService.mainGroupOf(target.value.communityId);
    const groups = yield* pollAudienceService.noticeTargets(target.value.id, Option.toArray(fallback), []);
    const locale = yield* communityService.groupLocaleOf(target.value.communityId);

    yield* Effect.all(
        Array.from(groups, group =>
            noticeService.notifyPromoted({ target: target.value, promoted: outcome.value.promoted, group, locale }).pipe(
                Effect.tapCause(cause =>
                    Effect.logWarning('promotion_notice_failed', failureDetails(cause), { sessionId: target.value.id })
                ),
                Effect.ignore
            )
        ),
        { concurrency: 1, discard: true }
    );
});
