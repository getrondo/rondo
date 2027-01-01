import { CommunityService, GroupService, GroupSettingsService, TelegramAccountService, AccessService } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { languageScreen } from '../../@generic/screen/language.screen.ts';
import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { isLocale } from '../../@generic/type-guard/is-locale.type-guard.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { GroupMenuService } from '../service/group-menu.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { groupCallback } from '../../@generic/util/group-callback.util.ts';

// Anyone may look and stop the bot, only the approver may let it into a group
export const handleGroupTap = Effect.fn('Bot.handleGroupTap')(function* (
    user: MenuUserInterface,
    callback: NonNullable<ReturnType<typeof groupCallback.parse>>,
    messageId: number
) {
    const { groupsScreen, showGroup, leave, decide } = yield* GroupMenuService;
    const { showScreen } = yield* PrivateChatService;
    const community = yield* CommunityService;
    const groupService = yield* GroupService;
    const groupSettingsService = yield* GroupSettingsService;

    const telegramAccountService = yield* TelegramAccountService;

    const { op, chatId } = callback;
    const tap = { chatId, messageId };

    if (op === 'a' || !Number.isSafeInteger(chatId)) {
        const screen = yield* groupsScreen(user);
        yield* showScreen(user.chatId, messageId, screen);

        return Option.none<string>();
    }

    if (op === 's') {
        yield* showGroup(user, tap, '');

        return Option.none<string>();
    }

    const isApprover = yield* groupSettingsService.isApproverOf(user.tgUserId, user.communityId);
    const { ownerTgUserIds } = yield* AccessService;

    if (op === 'p' && callback.value === '0') {
        yield* groupService.setSwitch(
            {
                communityId: user.communityId,
                chatId: BigInt(chatId),
                actorPersonId: yield* telegramAccountService.personIdOf(user.tgUserId)
            },
            { isPosting: false }
        );
        yield* showGroup(user, tap, '');

        return Option.none<string>();
    }

    if (op === 'l' && (isApprover || ownerTgUserIds.has(user.tgUserId))) {
        yield* leave(user, tap);

        return Option.none<string>();
    }

    if (!isApprover) {
        return Option.some(menuText(user.locale, 'groupOnlyApprover'));
    }

    if (op === 'language' || op === 'set-language') {
        const linked = yield* community.linkedChatsOf(user.communityId);
        if (!linked.some(chat => chat.chatId === BigInt(chatId))) {
            return Option.some(menuText(user.locale, 'stale'));
        }
        const choice = callback.value;
        if (op === 'set-language') {
            if (!isLocale(choice)) {
                return Option.some(menuText(user.locale, 'stale'));
            }
            yield* community.setGroupLocale(user.communityId, choice);
            yield* showGroup(user, tap, '');
        } else {
            const locale = yield* community.groupLocaleOf(user.communityId);
            yield* showScreen(user.chatId, messageId, languageScreen(user.locale, { chatId, locale }));
        }
        return Option.none<string>();
    }

    yield* decide(user, op === 'p' || op === 'm' ? `${op}${callback.value}` : op, tap);

    return Option.none<string>();
});
