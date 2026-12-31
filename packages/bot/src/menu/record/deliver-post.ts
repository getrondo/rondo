import { isDefined } from '@rnw-community/shared';
import { PostDeliveryService, PollAudienceService, ActionFailedError, CommunityService, GameRecordService } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { boardLinkOf } from '../../board/board-links';

import { recordPost } from './record-post';

// The group that has the post or may have it, else the one that got the poll of this game, otherwise the main one
export const postTargetOf = Effect.fn('Bot.postTargetOf')(function* (communityId: string, sessionId: string) {
    const postDeliveryService = yield* PostDeliveryService;
    const pollAudienceService = yield* PollAudienceService;
    const communityService = yield* CommunityService;

    const linked = yield* communityService.linkedChatsOf(communityId);
    const row = yield* postDeliveryService.rowOf(sessionId);
    const holder = row?.status === 'refused' ? null : linked.find(({ chatId }) => chatId === row?.chatId);

    if (isDefined(row) && isDefined(holder)) {
        return { ...holder, topicId: row.topicId };
    }

    const chats = linked.filter(({ isPosting }) => isPosting);
    const polled = yield* pollAudienceService.audience(sessionId);
    const audience = new Set(polled.map(({ chatId }) => chatId));
    const main = yield* communityService.mainGroupOf(communityId);
    const own = chats.find(({ chatId }) => audience.has(chatId));
    const target = own ?? chats.find(({ chatId }) => Option.exists(main, group => group.chatId === chatId));

    return isDefined(target) ? target : yield* ActionFailedError.make({ failure: { code: 'no_group' } });
});

export type PostTarget = Effect.Success<ReturnType<typeof postTargetOf>>;

export const renderRecord = Effect.fn('Bot.renderRecord')(function* (sessionId: string) {
    const gameRecordService = yield* GameRecordService;
    const communityService = yield* CommunityService;

    const view = yield* gameRecordService.load(sessionId);
    const locale = yield* communityService.groupLocaleOf(view.game.communityId);
    const boardLink = yield* boardLinkOf(sessionId);

    return { communityId: view.game.communityId, content: recordPost(locale, view, boardLink), refreshAt: null };
});

export const refreshPost = Effect.fn('Bot.refreshPost')(function* (sessionId: string, deadline?: Date) {
    const delivery = yield* PostDeliveryService;
    yield* delivery.posts('record', renderRecord).refreshPost(sessionId, deadline);
});
