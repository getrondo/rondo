import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';

import { DecisionService } from '../../../src/action/service/decision.service.ts';
import { CommunityService } from '../../../src/community/service/community.service.ts';

import type { ActionIdType } from '@rondo/contracts';

export const answerAs = Effect.fn('Testing.answerAs')(function* (
    actionId: ActionIdType,
    tgUserId: bigint,
    { confirm = true, now }: { readonly confirm?: boolean; readonly now?: Date } = {}
) {
    const decisionService = yield* DecisionService;
    const communityService = yield* CommunityService;

    return yield* decisionService.decide({
        actionId,
        tgUserId,
        confirm,
        ...(isDefined(now) ? { now } : {}),
        context: (communityId, requester) =>
            communityService.mainGroupOf(communityId).pipe(
                Effect.orDie,
                Effect.map(group => ({
                    communityId,
                    timezone: 'Europe/Vienna',
                    group,
                    groupLocale: 'uk' as const,
                    actorPersonId: null,
                    requester
                }))
            )
    });
});
