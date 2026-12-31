import * as Effect from 'effect/Effect';

import { PublishClaimService } from '../lineup/service/publish-claim.service.ts';
import { GamePostService } from '../post/service/game-post.service.ts';
import { ResultService } from '../record/service/result.service.ts';
import { storeLineup } from '../roster/store-lineup.ts';
import { TeamDraftService } from '../team/service/team-draft.service.ts';

// The teams of a recorded result, and those being sent right now, are not replaced by a squad typed in a chat
export const isSquadFixed = Effect.fn('Core.isSquadFixed')(function* (sessionId: string) {
    const resultService = yield* ResultService;
    const publishClaimService = yield* PublishClaimService;

    return (yield* resultService.hasResult(sessionId)) || (yield* publishClaimService.isPublishing(sessionId));
});

// A squad posted in a chat is stored, and an open draft starts again from it
export const storeHandSquad = Effect.fn('Core.storeHandSquad')(function* (input: Parameters<typeof storeLineup>[0]) {
    const teamDraftService = yield* TeamDraftService;
    const gamePostService = yield* GamePostService;

    yield* storeLineup(input);
    yield* gamePostService.markStale(input.sessionId, 'list');
    yield* teamDraftService.reseed(input.communityId, input.sessionId);
});
