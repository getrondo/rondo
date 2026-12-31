import * as Effect from 'effect/Effect';

import { TeamDraftService } from '../../../src/team/service/team-draft.service.ts';
import { swapPlayers } from '../../../src/team/util/swap-players.util.ts';

export const swapFirsts = Effect.fn('test.swapFirsts')(function* (target: { readonly communityId: string; readonly sessionId: string }) {
    const teamDraftService = yield* TeamDraftService;

    const { row } = yield* teamDraftService.open(target.communityId, target.sessionId, null);
    const [first = '', second = ''] = row.state.teams.map(members => members[0] ?? '');
    yield* teamDraftService.change({ sessionId: target.sessionId, version: row.version, key: 'w', actorPersonId: null }, state =>
        Effect.succeed(swapPlayers(state, first, second))
    );

    return second;
});
