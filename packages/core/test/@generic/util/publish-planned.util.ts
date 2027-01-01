import { type SessionIdType, type CommunityIdType, LocaleEnum } from '@rondo/contracts';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { LineupPlanService } from '../../../src/team/service/lineup-plan.service.ts';
import { LineupPublishService } from '../../../src/team/service/lineup-publish.service.ts';
import { ownerApproval } from '../constant/owner-approval.constant.ts';

export const publishPlanned = Effect.fn('test.publishPlanned')(function* (
    game: { readonly communityId: CommunityIdType; readonly sessionId: SessionIdType },
    retryToken: string | null = null
) {
    const lineupPlanService = yield* LineupPlanService;
    const lineupPublishService = yield* LineupPublishService;

    const input = {
        ...game,
        locale: LocaleEnum.UK,
        actorPersonId: null,
        approval: ownerApproval,
        privateChatId: null,
        fallback: Option.none(),
        retryToken
    };
    const plan = yield* lineupPlanService.plan(input);

    return yield* lineupPublishService.publish({ ...input, version: plan.version, fingerprint: plan.fingerprint });
});
