import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { AwaitingEnum } from '@rondo/contracts';
import { causeCodes, CommunityService, GroupSettingsService, GroupService, TelegramAccountService } from '@rondo/core';
import { TelegramService, escapeHtml } from '@rondo/telegram';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { groupCallback } from '../../@generic/util/group-callback.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { askScreen } from '../screen/ask.screen.ts';
import { groupScreen } from '../screen/group.screen.ts';
import { leaveScreen } from '../screen/leave.screen.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';

interface GroupTap {
    readonly chatId: number;
    readonly messageId: number;
}

// The chat as Telegram knows it, none when the bot is not in the group
const liveChat = Effect.fn('GroupMenuService.liveChat')(function* (chatId: number) {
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

export class GroupMenuService extends Context.Service<GroupMenuService>()('@rondo/bot/GroupMenuService', {
    make: Effect.gen(function* () {
        const communityService = yield* CommunityService;
        const groupSettingsService = yield* GroupSettingsService;
        const groupService = yield* GroupService;
        const dialogService = yield* DialogService;
        const telegramAccountService = yield* TelegramAccountService;
        const { showScreen } = yield* PrivateChatService;

        const groupsScreen = Effect.fn('GroupMenuService.groupsScreen')(function* (user: MenuUserInterface) {
            const chats = yield* communityService.linkedChatsOf(user.communityId);
            const known = yield* groupSettingsService.knownChatsOf(user.communityId);
            const waiting = known.filter(({ chatId }) => !chats.some(chat => chat.chatId === BigInt(chatId)));

            return {
                text: menuText(user.locale, isNotEmptyArray([...chats, ...waiting]) ? 'groupsTitle' : 'groupsNone'),
                keyboard: [
                    ...chats.map(chat => [
                        { text: fitLabel(chat.title, buttonBudget(1)), callback_data: groupCallback.build('s', chat.chatId) }
                    ]),
                    ...waiting.map(chat => [
                        { text: fitLabel(`➕ ${chat.title}`, buttonBudget(1)), callback_data: groupCallback.build('q', chat.chatId) }
                    ]),
                    [{ text: menuText(user.locale, 'home_'), callback_data: menuCallback.build('h') }]
                ]
            } satisfies ScreenInterface;
        });

        const showGroup = Effect.fn('GroupMenuService.showGroup')(function* (
            user: MenuUserInterface,
            { chatId, messageId }: GroupTap,
            header: string
        ) {
            const chats = yield* communityService.linkedChatsOf(user.communityId);
            const chat = chats.find(entry => entry.chatId === BigInt(chatId));
            const groupLocale = yield* communityService.groupLocaleOf(user.communityId);
            const screen = isDefined(chat) ? groupScreen(user.locale, { ...chat, groupLocale }, header) : yield* groupsScreen(user);
            yield* showScreen(user.chatId, messageId, screen);
        });

        const decide = Effect.fn('GroupMenuService.decide')(function* (user: MenuUserInterface, op: string, tap: GroupTap) {
            const { chatId, messageId } = tap;
            const known = yield* groupSettingsService.findKnownChat(chatId);
            const linked = yield* communityService.findLinkedChat(BigInt(chatId));
            const live =
                op === 'q' || op === 'y' ? yield* liveChat(chatId) : linked.pipe(Option.map(found => ({ title: found.title, type: '' })));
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

                        return yield* showScreen(user.chatId, messageId, {
                            ...groups,
                            text: menuText(user.locale, 'groupNotIn', { title })
                        });
                    }

                    if (op === 'q') {
                        return yield* showScreen(user.chatId, messageId, askScreen(user.locale, known.value.chat, live.value.title));
                    }

                    yield* groupService.link({ ...chat, ...live.value });

                    return yield* showGroup(user, tap, menuText(user.locale, 'groupLinked', { title }));
                }
                case 't': {
                    yield* dialogService.write({ ...user, messageId, awaiting: AwaitingEnum.GROUP_TOPIC, draft: { chatId } }, null);

                    return yield* showScreen(user.chatId, messageId, {
                        text: menuText(user.locale, 'groupTopicAsk', { title }),
                        keyboard: [[{ text: menuText(user.locale, 'groupTopicCancel'), callback_data: groupCallback.build('k', chatId) }]]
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

        const leave = Effect.fn('GroupMenuService.leave')(function* (user: MenuUserInterface, { chatId, messageId }: GroupTap) {
            const telegram = yield* TelegramService;
            const left = yield* telegram
                .call('leaveChat', api => api.leaveChat(chatId))
                .pipe(
                    Effect.as('groupLeft' as const),
                    Effect.catchTag('TelegramApiError', error =>
                        Effect.logWarning('group_leave_failed', causeCodes(error), {
                            communityId: user.communityId,
                            isUncertain: error.isUncertain
                        }).pipe(Effect.as('groupNotLeft' as const))
                    )
                );
            yield* showScreen(user.chatId, messageId, { text: menuText(user.locale, left), keyboard: [] });
        });

        return { groupsScreen, showGroup, decide, leave };
    })
}) {
    static readonly layer = Layer.effect(GroupMenuService, GroupMenuService.make);
}
