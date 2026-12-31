import * as Effect from 'effect/Effect';

import { decideAction } from '../../../src/actions/pending-action.service.ts';
import { groupFor } from '../../../src/testing/util/group-for.util.ts';
import { proposeAs } from '../../../src/testing/util/propose-as.util.ts';

import type { ActionSchema } from '@rondo/contracts';

export const confirmAsOwner = Effect.fn('Testing.confirmAsOwner')(function* (
    communityId: string,
    action: typeof ActionSchema.Type,
    chatId?: bigint
) {
    const group = yield* groupFor(communityId, chatId);
    const actionId = yield* proposeAs(communityId, 42n, action);

    return yield* decideAction({
        actionId,
        tgUserId: 42n,
        confirm: true,
        context: id => Effect.succeed({ communityId: id, timezone: 'Europe/Vienna', group, groupLocale: 'uk', actorPersonId: null })
    });
});
