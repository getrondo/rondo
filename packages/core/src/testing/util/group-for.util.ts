import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { CommunityService } from '../../community/service/community.service.ts';

import { linkGroup } from './link-group.util.ts';

export const groupFor = Effect.fn('Testing.groupFor')(function* (communityId: string, chatId?: bigint) {
    const communityService = yield* CommunityService;

    const linked = yield* communityService.mainGroupOf(communityId);

    if (Option.isNone(linked) && isDefined(chatId)) {
        yield* linkGroup(communityId, { chatId: Number(chatId) });

        return Option.some({ chatId, topicId: null });
    }

    return linked;
});
