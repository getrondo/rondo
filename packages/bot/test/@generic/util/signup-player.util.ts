import { MembershipStatusEnum, type CommunityIdType } from '@rondo/contracts';
import { TelegramAccountService } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { conversation } from './conversation.util.ts';

import type { TelegramRecorderInterface } from '@rondo/telegram/testing';

export const signupPlayer = Effect.fn('Test.signupPlayer')(function* (
    recorder: TelegramRecorderInterface,
    communityId: CommunityIdType,
    id: number
) {
    const accounts = yield* TelegramAccountService;
    const user = { id, first_name: `Player ${id}`, is_bot: false as const, language_code: 'uk' };
    const personId = yield* accounts.syncMember(communityId, { id: BigInt(id), firstName: user.first_name }, MembershipStatusEnum.ACTIVE);
    const player = conversation(recorder, user);
    yield* player.type('/start');
    return { ...player, personId, user };
});
