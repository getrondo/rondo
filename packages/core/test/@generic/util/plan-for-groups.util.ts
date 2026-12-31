import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { LineupPlanService } from '../../../src/team/service/lineup-plan.service.ts';

export const planForGroups = Effect.fn('test.planForGroups')(function* (game: {
    readonly communityId: string;
    readonly sessionId: string;
}) {
    const lineupPlanService = yield* LineupPlanService;
    return yield* lineupPlanService.plan({ ...game, locale: 'uk', privateChatId: null, fallback: Option.none() });
});
