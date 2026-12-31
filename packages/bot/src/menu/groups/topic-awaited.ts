import { AwaitingEnum, DraftSchema } from '@rondo/contracts';
import { GroupService, TelegramAccountService, GroupSettingsService, CommunityService } from '@rondo/core';
import { escapeHtml, type MessageType } from '@rondo/telegram';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { DialogService } from '../../dialog/service/dialog.service.ts';
import { menuText } from '../menu-text';

import { tellApprover } from './tell';

const decodeDraft = Schema.decodeUnknownOption(DraftSchema.cases.topic);

// The approver said they would write in the topic, and nobody else's message counts
export const isTopicAwaited = Effect.fn('Bot.isTopicAwaited')(function* (tgUserId: number, chatId: number) {
    const dialogService = yield* DialogService;

    const now = yield* DateTime.nowAsDate;
    const state = yield* dialogService.load(BigInt(tgUserId), now);

    return state.pipe(
        Option.filter(({ awaiting }) => awaiting === AwaitingEnum.GROUP_TOPIC),
        Option.flatMap(({ draft }) => decodeDraft(draft)),
        Option.exists(draft => draft.chatId === chatId)
    );
});

export const bindTopic = Effect.fn('Bot.bindTopic')(function* (
    tgUserId: number,
    { id: chatId, title: liveTitle, type }: MessageType['chat'],
    topicId: number | null
) {
    const groupService = yield* GroupService;

    const dialogService = yield* DialogService;

    const groupSettingsService = yield* GroupSettingsService;
    const communityService = yield* CommunityService;

    const telegramAccountService = yield* TelegramAccountService;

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
        keyboard: [[{ text: menuText(locale, 'groupOpen'), callback_data: `g:s:${chatId}` }]]
    }));
});
