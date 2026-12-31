import * as Effect from 'effect/Effect';

import { describeAction } from '../../actions/describe-action.ts';
import { proposeAction } from '../../actions/pending-action.service.ts';
import { CommunityService } from '../../community/service/community.service.ts';
import { withNotice } from '../../notify/notice-preview.ts';

import { groupFor } from './group-for.util.ts';

import type { ActionSchema } from '@rondo/contracts';

export const proposeAs = Effect.fn('Testing.proposeAs')(function* (
    communityId: string,
    tgUserId: bigint,
    action: typeof ActionSchema.Type
) {
    const communityService = yield* CommunityService;

    const group = yield* groupFor(communityId);
    const context = { communityId, group, groupLocale: yield* communityService.groupLocaleOf(communityId) };
    const shown = yield* withNotice(action, context);
    const summary = yield* describeAction(shown, 'uk', communityId);

    return yield* proposeAction({ communityId, tgUserId, action: shown, summary });
});
