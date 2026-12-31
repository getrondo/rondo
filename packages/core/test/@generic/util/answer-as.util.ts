import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';

import { decideAction } from '../../../src/actions/pending-action.service.ts';
import { CommunityService } from '../../../src/community/service/community.service.ts';

export const answerAs = (
    actionId: string,
    tgUserId: bigint,
    { confirm, now }: { readonly confirm: boolean; readonly now: Date | undefined }
) =>
    decideAction({
        actionId,
        tgUserId,
        confirm,
        ...(isDefined(now) ? { now } : {}),
        context: (communityId, requester) =>
            Effect.gen(function* () {
                const communityService = yield* CommunityService;
                return yield* communityService.mainGroupOf(communityId);
            }).pipe(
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
