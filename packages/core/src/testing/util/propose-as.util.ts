import { type CommunityIdType, type ActionSchema, LocaleEnum } from '@rondo/contracts';
import * as Effect from 'effect/Effect';

import { ActionSummaryService } from '../../action/service/action-summary.service.ts';
import { NoticePreviewService } from '../../action/service/notice-preview.service.ts';
import { ProposalService } from '../../action/service/proposal.service.ts';
import { CommunityService } from '../../community/service/community.service.ts';

import { groupFor } from './group-for.util.ts';

export const proposeAs = Effect.fn('Testing.proposeAs')(function* (
    communityId: CommunityIdType,
    tgUserId: bigint,
    action: typeof ActionSchema.Type
) {
    const noticePreviewService = yield* NoticePreviewService;
    const actionSummaryService = yield* ActionSummaryService;
    const proposalService = yield* ProposalService;

    const communityService = yield* CommunityService;

    const group = yield* groupFor(communityId);
    const profile = yield* communityService.profile(communityId).pipe(Effect.flatMap(Effect.fromOption), Effect.orDie);
    const context = { communityId, group, groupLocale: profile.locale, timezone: profile.timezone };
    const shown = yield* noticePreviewService.withNotice(action, context);
    const summary = yield* actionSummaryService.describe(shown, LocaleEnum.UK, communityId);

    return yield* proposalService.propose({ communityId, tgUserId, action: shown, summary });
});
