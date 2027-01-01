import * as Effect from 'effect/Effect';

import { TeamService } from '../../team/service/team.service.ts';

import { groupFor } from './group-for.util.ts';

import type { SessionIdType, CommunityIdType, ActionSchema } from '@rondo/contracts';

export const teamsActionAsOwner = Effect.fn('Testing.teamsActionAsOwner')(function* (
    { communityId, sessionId }: { readonly communityId: CommunityIdType; readonly sessionId: SessionIdType },
    teams: (typeof ActionSchema.cases.publish_teams.Type)['teams'] | null,
    chatId?: bigint
) {
    const teamService = yield* TeamService;

    const fallback = yield* groupFor(communityId, chatId);
    return yield* teamService.propose({
        communityId,
        sessionId,
        teams,
        teamCount: 2,
        locale: 'uk',
        privateChatId: null,
        fallback,
        actorPersonId: null
    });
});
