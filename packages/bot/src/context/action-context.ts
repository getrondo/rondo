import { TelegramAccountService, CommunityService } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import type { ActionContext } from '@rondo/core/actions/action.model';

export const actionContextFor = Effect.fn('Bot.actionContext')(function* (communityId: string, requester: bigint) {
    const communityService = yield* CommunityService;

    const telegramAccountService = yield* TelegramAccountService;

    const profile = yield* communityService.profile(communityId);

    return {
        communityId,
        timezone: Option.match(profile, { onNone: () => 'Europe/Vienna', onSome: value => value.timezone }),
        group: yield* communityService.mainGroupOf(communityId),
        groupLocale: yield* communityService.groupLocaleOf(communityId),
        actorPersonId: yield* telegramAccountService.personIdOf(requester),
        requester
    } satisfies ActionContext;
}, Effect.orDie);
