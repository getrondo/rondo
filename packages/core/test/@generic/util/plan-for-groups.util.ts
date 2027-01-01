import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { LineupPlanService } from '../../../src/team/service/lineup-plan.service.ts';

import type { SessionIdType, CommunityIdType } from '@rondo/contracts';

export const planForGroups = Effect.fn('test.planForGroups')(function* (game: {
    readonly communityId: CommunityIdType;
    readonly sessionId: SessionIdType;
}) {
    const lineupPlanService = yield* LineupPlanService;
    return yield* lineupPlanService.plan({ ...game, locale: 'uk', privateChatId: null, fallback: Option.none() });
});
