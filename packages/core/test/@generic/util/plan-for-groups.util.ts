import { type SessionIdType, type CommunityIdType, LocaleEnum } from '@rondo/contracts';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { LineupPlanService } from '../../../src/team/service/lineup-plan.service.ts';

export const planForGroups = Effect.fn('test.planForGroups')(function* (game: {
    readonly communityId: CommunityIdType;
    readonly sessionId: SessionIdType;
}) {
    const lineupPlanService = yield* LineupPlanService;
    return yield* lineupPlanService.plan({ ...game, locale: LocaleEnum.UK, privateChatId: null, fallback: Option.none() });
});
