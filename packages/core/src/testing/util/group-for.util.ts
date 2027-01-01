import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { CommunityService } from '../../community/service/community.service.ts';

import { linkGroup } from './link-group.util.ts';

import type { CommunityIdType } from '@rondo/contracts';

export const groupFor = Effect.fn('Testing.groupFor')(function* (communityId: CommunityIdType, chatId?: bigint) {
    const communityService = yield* CommunityService;

    const linked = yield* communityService.mainGroupOf(communityId);

    if (Option.isNone(linked) && isDefined(chatId)) {
        yield* linkGroup(communityId, { chatId: Number(chatId) });

        return Option.some({ chatId, topicId: null });
    }

    return linked;
});
