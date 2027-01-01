import { isEmptyArray } from '@rnw-community/shared';
import {
    type PromotedPlayerInterface,
    TeamDraftService,
    NoticeService,
    PollAudienceService,
    CommunityService,
    SessionService,
    isClosed
} from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { TeamNoticeService } from '../../team/service/team-notice.service.ts';

import type { SessionIdType } from '@rondo/contracts';

export const rosterChanged = Effect.fn('Bot.rosterChanged')(function* <Failure = never>(
    { sessionId, promoted }: { readonly sessionId: SessionIdType; readonly promoted: readonly PromotedPlayerInterface[] },
    now: Date,
    claim: Effect.Effect<boolean, Failure> = Effect.succeed(true)
) {
    const { notifyRosterChange } = yield* TeamNoticeService;

    const noticeService = yield* NoticeService;
    const pollAudienceService = yield* PollAudienceService;
    const communityService = yield* CommunityService;
    const sessionService = yield* SessionService;

    // The team editor locks the draft first. A vote must release the session before touching that draft
    const drafts = yield* TeamDraftService;
    yield* drafts.markRosterChanged(sessionId, now);
    // Once the mention is claimed, a retry can only refresh the player list
    if (!isEmptyArray(promoted)) {
        const target = yield* sessionService.get(sessionId);
        if (Option.isNone(target) || isClosed(target.value.status)) {
            return;
        }

        const fallback = yield* communityService.mainGroupOf(target.value.communityId);
        const groups = yield* pollAudienceService.noticeTargets(sessionId, Option.toArray(fallback), []);
        const locale = yield* communityService.groupLocaleOf(target.value.communityId);
        if (yield* claim) {
            yield* noticeService.notifyPromoted({ target: target.value, promoted, groups, locale });
        }
    }

    yield* notifyRosterChange(sessionId, now).pipe(
        Effect.catchCause(cause => Effect.logError('team_change_delivery_failed', failureDetails(cause), { sessionId }))
    );
});
