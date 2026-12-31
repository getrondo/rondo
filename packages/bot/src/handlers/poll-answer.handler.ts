import { isDefined, isEmptyArray } from '@rnw-community/shared';
import { PollAudienceService, VoteService, SessionService, CommunityService, NoticeService } from '@rondo/core';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { toTelegramUser } from '../context/telegram-user.mapper';
import { rosterChanged } from '../menu/teams/teams-notify';

import type { TelegramUpdateType } from '@rondo/telegram';

type PollAnswer = Extract<TelegramUpdateType, { readonly poll_answer: unknown }>['poll_answer'];

export const handlePollAnswer = Effect.fn('Bot.handlePollAnswer')(function* (answer: PollAnswer) {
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
            Effect.catchCause(cause => Effect.logError('[teams] roster change not noted', cause))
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

    for (const group of groups) {
        yield* noticeService
            .notifyPromoted({ target: target.value, promoted: outcome.value.promoted, group, locale })
            .pipe(Effect.tapCause(Effect.logWarning), Effect.ignore);
    }
});
