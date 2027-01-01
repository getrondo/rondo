import { requiredId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';

import { TeamDraftService } from '../../../src/team/service/team-draft.service.ts';
import { swapPlayers } from '../../../src/team/util/swap-players.util.ts';

import type { SessionIdType, CommunityIdType } from '@rondo/contracts';

export const swapFirsts = Effect.fn('test.swapFirsts')(function* (target: {
    readonly communityId: CommunityIdType;
    readonly sessionId: SessionIdType;
}) {
    const teamDraftService = yield* TeamDraftService;

    const { row } = yield* teamDraftService.open(target.communityId, target.sessionId, null);
    const first = requiredId(row.state.teams[0]?.[0]);
    const second = requiredId(row.state.teams[1]?.[0]);
    yield* teamDraftService.change({ sessionId: target.sessionId, version: row.version, key: 'w', actorPersonId: null }, state =>
        Effect.succeed(swapPlayers(state, first, second))
    );

    return second;
});
