import { TelegramAccountService, CommunityService } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { toTelegramUser } from '../context/telegram-user.mapper';

import type { MembershipStatusEnum } from '@rondo/contracts';
import type { ChatMemberType, ChatMemberUpdatedType, UserType } from '@rondo/telegram';

export const presenceOf = (member: ChatMemberType): `${MembershipStatusEnum}` => {
    if (member.status === 'kicked') {
        return 'removed';
    }

    return member.status === 'left' || (member.status === 'restricted' && member.is_member !== true) ? 'left' : 'active';
};

export const syncGroupUsers = Effect.fn('Bot.syncGroupUsers')(function* (
    communityId: string,
    users: readonly UserType[],
    presence: 'active' | 'left'
) {
    const telegramAccountService = yield* TelegramAccountService;

    for (const user of users.filter(({ is_bot: isBot }) => !isBot)) {
        yield* telegramAccountService.syncMember(communityId, toTelegramUser(user), presence);
    }
});

export const handleChatMember = Effect.fn('Bot.handleChatMember')(function* (update: ChatMemberUpdatedType) {
    const communityService = yield* CommunityService;

    const telegramAccountService = yield* TelegramAccountService;

    const chat = yield* communityService.findLinkedChat(BigInt(update.chat.id));
    const member = update.new_chat_member;

    if (Option.isSome(chat) && !member.user.is_bot) {
        yield* telegramAccountService.syncMember(chat.value.communityId, toTelegramUser(member.user), presenceOf(member));
    }
});
