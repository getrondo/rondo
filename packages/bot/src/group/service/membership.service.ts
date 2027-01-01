import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type CommunityIdType, DraftSchema, AwaitingEnum, type LocaleEnum, MembershipStatusEnum } from '@rondo/contracts';
import { GroupSettingsService, CommunityService, GroupService, TelegramAccountService } from '@rondo/core';
import {
    escapeHtml,
    type TelegramUpdateType,
    type ChatMemberType,
    type MessageType,
    type ChatMemberUpdatedType,
    type UserType
} from '@rondo/telegram';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { toTelegramUser } from '../../@generic/mapper/to-telegram-user.mapper.ts';
import { groupCallback } from '../../@generic/util/group-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { AdminNoticeService } from '../../notice/service/admin-notice.service.ts';
import { askScreen } from '../screen/ask.screen.ts';
import { leaveScreen } from '../screen/leave.screen.ts';

const chatOf = (update: TelegramUpdateType) => {
    if ('message' in update) {
        return update.message.chat;
    }

    return 'chat_member' in update ? update.chat_member.chat : null;
};

const decodeDraft = Schema.decodeUnknownOption(DraftSchema.cases.topic);

const presenceOf = (member: ChatMemberType): MembershipStatusEnum => {
    if (member.status === 'kicked') {
        return MembershipStatusEnum.REMOVED;
    }

    return member.status === 'left' || (member.status === 'restricted' && member.is_member !== true)
        ? MembershipStatusEnum.LEFT
        : MembershipStatusEnum.ACTIVE;
};

const isPresent = (member: ChatMemberType | undefined): boolean => isDefined(member) && presenceOf(member) === MembershipStatusEnum.ACTIVE;

const rightsMissing = (locale: LocaleEnum, member: ChatMemberType): string[] => [
    ...(member.status === 'restricted' && (member.can_send_messages !== true || member.can_send_polls !== true)
        ? [menuText(locale, 'rightSend')]
        : []),
    ...(member.status !== 'administrator' || member.can_pin_messages !== true ? [menuText(locale, 'rightPin')] : [])
];

const withRights = (locale: LocaleEnum, member: ChatMemberType, title: string): string[] => {
    const rights = rightsMissing(locale, member);

    return isNotEmptyArray(rights) ? [menuText(locale, 'groupRights', { title: escapeHtml(title), rights: rights.join(', ') })] : [];
};

export class MembershipService extends Context.Service<MembershipService>()('@rondo/bot/MembershipService', {
    make: Effect.gen(function* () {
        const dialogService = yield* DialogService;
        const groupSettingsService = yield* GroupSettingsService;
        const communityService = yield* CommunityService;

        const groupService = yield* GroupService;
        const telegramAccountService = yield* TelegramAccountService;
        const { claimUnknown, tellOwners, tellApprover } = yield* AdminNoticeService;
        // The approver said they would write in the topic, and nobody else's message counts
        const isTopicAwaited = Effect.fn('MembershipService.isTopicAwaited')(function* (tgUserId: number, chatId: number) {
            const now = yield* DateTime.nowAsDate;
            const state = yield* dialogService.load(BigInt(tgUserId), now);

            return state.pipe(
                Option.filter(({ awaiting }) => awaiting === AwaitingEnum.GROUP_TOPIC),
                Option.flatMap(({ draft }) => decodeDraft(draft)),
                Option.exists(draft => draft.chatId === chatId)
            );
        });

        const isExpected = Effect.fn('MembershipService.isExpected')(function* ({
            chat,
            from,
            migrate_to_chat_id: migratedTo
        }: MessageType) {
            if (isDefined(migratedTo)) {
                const known = yield* groupSettingsService.findKnownChat(chat.id);

                return Option.isSome(known);
            }

            return isDefined(from) && (yield* isTopicAwaited(from.id, chat.id));
        });

        // What is said in a chat the bot was not linked to is none of its business: nothing is stored, not even the update
        const isForeign = Effect.fn('MembershipService.isForeign')(function* (update: TelegramUpdateType) {
            const chat = chatOf(update);

            if (!isDefined(chat) || chat.type === 'private') {
                return false;
            }

            const linked = yield* communityService.findLinkedChat(BigInt(chat.id));

            return Option.isNone(linked) && !('message' in update && (yield* isExpected(update.message)));
        });

        const tellUnknown = Effect.fn('MembershipService.tellUnknown')(function* (chatId: number, title: string) {
            if (!(yield* groupSettingsService.isUpgrading(title)) && (yield* claimUnknown(chatId))) {
                yield* tellOwners(locale => leaveScreen(locale, chatId, menuText(locale, 'groupUnknown', { title: escapeHtml(title) })));
            }
        });

        const tellLinked = Effect.fn('MembershipService.tellLinked')(function* (
            { communityId, title }: { readonly communityId: CommunityIdType; readonly title: string },
            update: ChatMemberUpdatedType
        ) {
            const { chat, new_chat_member: member, old_chat_member: before } = update;
            const isLost = !isPresent(member) || (before?.status === 'administrator' && member.status !== 'administrator');

            if (isLost) {
                yield* groupService.setSwitch({ communityId, chatId: BigInt(chat.id), actorPersonId: null }, { isPosting: false });
            }

            yield* tellApprover(communityId, locale => ({
                text: [
                    ...(isLost
                        ? [menuText(locale, isPresent(member) ? 'groupDemoted' : 'groupRemoved', { title: escapeHtml(title) })]
                        : []),
                    ...(isPresent(member) ? withRights(locale, member, title) : []),
                    ...(!isLost && !isNotEmptyArray(rightsMissing(locale, member))
                        ? [menuText(locale, 'groupRightsDone', { title: escapeHtml(title) })]
                        : [])
                ].join('\n\n'),
                keyboard: [[{ text: menuText(locale, 'groupOpen'), callback_data: groupCallback.build('s', chat.id) }]]
            }));
        });

        // A group that became a supergroup keeps its settings, and one that was never linked is asked about again
        const tellMoved = Effect.fn('MembershipService.tellMoved')(function* (chatId: number) {
            const linked = yield* communityService.findLinkedChat(BigInt(chatId));
            const known = yield* groupSettingsService.findKnownChat(chatId);

            if (Option.isSome(known)) {
                yield* tellApprover(known.value.communityId, locale =>
                    Option.match(linked, {
                        onNone: () => askScreen(locale, known.value.chat, known.value.chat.title),
                        onSome: ({ title }) => ({
                            text: menuText(locale, 'groupMoved', { title: escapeHtml(title) }),
                            keyboard: [[{ text: menuText(locale, 'groupOpen'), callback_data: groupCallback.build('s', chatId) }]]
                        })
                    })
                );
            }
        });

        const handleBotMembership = Effect.fn('MembershipService.handleBotMembership')(function* (update: ChatMemberUpdatedType) {
            const { chat, new_chat_member: member, old_chat_member: before } = update;

            if (chat.type === 'private') {
                return;
            }

            const linked = yield* communityService.findLinkedChat(BigInt(chat.id));
            const known = yield* groupSettingsService.findKnownChat(chat.id);

            if (Option.isSome(linked)) {
                yield* tellLinked(linked.value, update);
            } else if (isPresent(member) && !isPresent(before)) {
                yield* Option.match(known, {
                    onNone: () => tellUnknown(chat.id, chat.title ?? ''),
                    onSome: ({ communityId, chat: settings }) =>
                        tellApprover(communityId, locale => {
                            const screen = askScreen(locale, settings, chat.title ?? settings.title);

                            return {
                                ...screen,
                                text: [screen.text, ...withRights(locale, member, chat.title ?? settings.title)].join('\n\n')
                            };
                        })
                });
            }
        });

        const syncGroupUsers = Effect.fn('MembershipService.syncGroupUsers')(function* (
            communityId: CommunityIdType,
            users: readonly UserType[],
            presence: MembershipStatusEnum.ACTIVE | MembershipStatusEnum.LEFT
        ) {
            yield* Effect.all(
                Array.from(
                    users.filter(({ is_bot: isBot }) => !isBot),
                    user => telegramAccountService.syncMember(communityId, toTelegramUser(user), presence)
                ),
                { concurrency: 1, discard: true }
            );
        });

        const handleChatMember = Effect.fn('MembershipService.handleChatMember')(function* (update: ChatMemberUpdatedType) {
            const chat = yield* communityService.findLinkedChat(BigInt(update.chat.id));
            const member = update.new_chat_member;

            if (Option.isSome(chat) && !member.user.is_bot) {
                yield* telegramAccountService.syncMember(chat.value.communityId, toTelegramUser(member.user), presenceOf(member));
            }
        });

        const bindTopic = Effect.fn('MembershipService.bindTopic')(function* (
            tgUserId: number,
            { id: chatId, title: liveTitle, type }: MessageType['chat'],
            topicId: number | null
        ) {
            const known = yield* groupSettingsService.findKnownChat(chatId);

            if (Option.isNone(known) || !(yield* groupSettingsService.isApproverOf(BigInt(tgUserId), known.value.communityId))) {
                return;
            }

            const { communityId, chat } = known.value;
            const linked = yield* communityService.findLinkedChat(BigInt(chatId));
            const title = liveTitle ?? chat.title;
            yield* groupService.link({
                communityId,
                chatId: BigInt(chatId),
                topicId,
                title,
                type,
                actorPersonId: yield* telegramAccountService.personIdOf(BigInt(tgUserId))
            });
            yield* dialogService.clear(BigInt(tgUserId));
            yield* tellApprover(communityId, locale => ({
                text: menuText(locale, Option.isSome(linked) ? 'groupTopicSet' : 'groupLinkedTopic', { title: escapeHtml(title) }),
                keyboard: [[{ text: menuText(locale, 'groupOpen'), callback_data: groupCallback.build('s', chatId) }]]
            }));
        });

        return { isTopicAwaited, isForeign, tellMoved, handleBotMembership, syncGroupUsers, handleChatMember, bindTopic };
    })
}) {
    static readonly layer = Layer.effect(MembershipService, MembershipService.make);
}
