import { type CommunityIdType, type ActionSchema, LocaleEnum } from '@rondo/contracts';
import * as Effect from 'effect/Effect';

import { DecisionService } from '../../../src/action/service/decision.service.ts';
import { groupFor } from '../../../src/testing/util/group-for.util.ts';
import { proposeAs } from '../../../src/testing/util/propose-as.util.ts';

export const confirmAsOwner = Effect.fn('Testing.confirmAsOwner')(function* (
    communityId: CommunityIdType,
    action: typeof ActionSchema.Type,
    chatId?: bigint
) {
    const decisionService = yield* DecisionService;

    const group = yield* groupFor(communityId, chatId);
    const actionId = yield* proposeAs(communityId, 42n, action);

    return yield* decisionService.decide({
        actionId,
        tgUserId: 42n,
        confirm: true,
        context: id =>
            Effect.succeed({ communityId: id, timezone: 'Europe/Vienna', group, groupLocale: LocaleEnum.UK, actorPersonId: null })
    });
});
