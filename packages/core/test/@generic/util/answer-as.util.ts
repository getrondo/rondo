import { isDefined } from '@rnw-community/shared';
import { type ActionIdType, LocaleEnum } from '@rondo/contracts';
import * as Effect from 'effect/Effect';

import { DecisionService } from '../../../src/action/service/decision.service.ts';
import { CommunityService } from '../../../src/community/service/community.service.ts';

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
                    groupLocale: LocaleEnum.UK,
                    actorPersonId: null,
                    requester
                }))
            )
    });
});
