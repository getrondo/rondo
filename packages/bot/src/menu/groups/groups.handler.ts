import { isDefined } from '@rnw-community/shared';
import { AwaitingEnum } from '@rondo/contracts';
import { GroupService, TelegramAccountService, AccessService, CommunityService, GroupSettingsService } from '@rondo/core';
import { escapeHtml, TelegramService } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { DialogService } from '../../dialog/service/dialog.service.ts';
import { menuText } from '../menu-text';
import { showScreen } from '../show-screen';

import { askScreen, groupScreen, groupsScreen, leaveScreen } from './groups.screen';

import type { MenuUser } from '../screen.interface';

interface GroupTap {
    readonly chatId: number;
    readonly messageId: number;
}

const showGroup = Effect.fn('Bot.showGroup')(function* (user: MenuUser, { chatId, messageId }: GroupTap, header: string) {
    const communityService = yield* CommunityService;

    const chats = yield* communityService.linkedChatsOf(user.communityId);
    const chat = chats.find(entry => entry.chatId === BigInt(chatId));
    const screen = isDefined(chat) ? groupScreen(user.locale, chat, header) : yield* groupsScreen(user);
    yield* showScreen(user.chatId, messageId, screen);
});

// The chat as Telegram knows it, none when the bot is not in the group
const liveChat = Effect.fn('Bot.liveChat')(function* (chatId: number) {
    const telegram = yield* TelegramService;
    return yield* telegram
        .call('getChat', api => api.getChat(chatId))
        .pipe(
            Effect.map(({ title, type }) => Option.some({ title: title ?? '', type })),
            Effect.catchIf(
                error => !error.isUncertain && !error.isRateLimited,
                () => Effect.succeedNone
            )
        );
});

const decide = Effect.fn('Bot.decideGroup')(function* (user: MenuUser, op: string, tap: GroupTap) {
    const groupService = yield* GroupService;

    const dialogService = yield* DialogService;

    const groupSettingsService = yield* GroupSettingsService;
    const communityService = yield* CommunityService;

    const telegramAccountService = yield* TelegramAccountService;

    const { chatId, messageId } = tap;
    const known = yield* groupSettingsService.findKnownChat(chatId);
    const linked = yield* communityService.findLinkedChat(BigInt(chatId));
    const live = op === 'q' || op === 'y' ? yield* liveChat(chatId) : linked.pipe(Option.map(found => ({ title: found.title, type: '' })));
    const named = Option.orElse(live, () => known.pipe(Option.map(found => found.chat)));
    const title = escapeHtml(Option.getOrNull(named)?.title ?? '');
    const chat = {
        communityId: user.communityId,
        chatId: BigInt(chatId),
        actorPersonId: yield* telegramAccountService.personIdOf(user.tgUserId)
    };

    switch (op) {
        case 'q':
        case 'y': {
            if (Option.isNone(live) || Option.isNone(known)) {
                const groups = yield* groupsScreen(user);

                return yield* showScreen(user.chatId, messageId, { ...groups, text: menuText(user.locale, 'groupNotIn', { title }) });
            }

            if (op === 'q') {
                return yield* showScreen(user.chatId, messageId, askScreen(user.locale, known.value.chat, live.value.title));
            }

            yield* groupService.link({ ...chat, ...live.value });

            return yield* showGroup(user, tap, menuText(user.locale, 'groupLinked', { title }));
        }
        case 't': {
            yield* dialogService.save({
                tgUserId: user.tgUserId,
                communityId: user.communityId,
                messageId,
                awaiting: AwaitingEnum.GROUP_TOPIC,
                draft: { chatId },
                now: user.now
            });

            return yield* showScreen(user.chatId, messageId, {
                text: menuText(user.locale, 'groupTopicAsk', { title }),
                keyboard: [[{ text: menuText(user.locale, 'groupTopicCancel'), callback_data: `g:k:${chatId}` }]]
            });
        }
        case 'k': {
            yield* dialogService.clear(user.tgUserId);

            return yield* showGroup(user, tap, '');
        }
        case 'u': {
            yield* groupService.unlink(chat);

            return yield* showScreen(
                user.chatId,
                messageId,
                leaveScreen(user.locale, chatId, menuText(user.locale, 'groupUnlinked', { title }))
            );
        }
        case 'p1': {
            yield* groupService.setSwitch(chat, { isPosting: true });

            return yield* showGroup(user, tap, '');
        }
        case 'm0':
        case 'm1': {
            yield* groupService.setSwitch(chat, { isMentioning: op === 'm1' });

            return yield* showGroup(user, tap, '');
        }
        default: {
            return yield* showScreen(
                user.chatId,
                messageId,
                leaveScreen(user.locale, chatId, menuText(user.locale, 'groupDeclined', { title }))
            );
        }
    }
});

const leave = Effect.fn('Bot.leaveGroup')(function* (user: MenuUser, { chatId, messageId }: GroupTap) {
    const telegram = yield* TelegramService;
    const left = yield* telegram
        .call('leaveChat', api => api.leaveChat(chatId))
        .pipe(
            Effect.as('groupLeft' as const),
            Effect.catchTag('TelegramApiError', error =>
                Effect.logWarning('[groups] not left', error).pipe(Effect.as('groupNotLeft' as const))
            )
        );
    yield* showScreen(user.chatId, messageId, { text: menuText(user.locale, left), keyboard: [] });
});

// Anyone may look and stop the bot, only the approver may let it into a group
export const handleGroupTap = Effect.fn('Bot.handleGroupTap')(function* (user: MenuUser, parts: readonly string[], messageId: number) {
    const groupService = yield* GroupService;

    const groupSettingsService = yield* GroupSettingsService;

    const telegramAccountService = yield* TelegramAccountService;

    const [, op = '', ...args] = parts;
    const chatId = Number(args.at(-1));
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

    if (op === 'p' && args[0] === '0') {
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

    yield* decide(user, op === 'p' || op === 'm' ? `${op}${args[0]}` : op, tap);

    return Option.none<string>();
});
