import { isNotEmptyArray } from '@rnw-community/shared';
import { addDays, GameHistoryService, CommunityService, GroupSettingsService } from '@rondo/core';
import * as Effect from 'effect/Effect';

import type { MenuUser } from '../screen.interface';
import type { NewGameData } from './draft';

const weeklyKinds = ['training'] as const;
const historyDays = 400;

export const loadNewGameData = Effect.fn('Bot.loadNewGameData')(function* (user: MenuUser) {
    const communityService = yield* CommunityService;
    const groupSettingsService = yield* GroupSettingsService;

    const gameHistoryService = yield* GameHistoryService;

    const history = yield* gameHistoryService.football(user.communityId, addDays(user.today, -historyDays), weeklyKinds);
    const planned = yield* gameHistoryService.planned(user.communityId, user.today);
    const venues = yield* gameHistoryService.venueChoices(user.communityId, weeklyKinds);
    const linked = yield* communityService.postingChatsOf(user.communityId);
    const known = yield* groupSettingsService.knownChatsOf(user.communityId);
    const chats = linked.map(chat => ({
        id: String(chat.chatId),
        title: chat.title,
        topicId: chat.topicId,
        weekdays: known.find(({ chatId }) => BigInt(chatId) === chat.chatId)?.weekdays ?? []
    }));
    const lastChatId = yield* gameHistoryService.lastPollChatOf(user.tgUserId);
    const created = yield* gameHistoryService.createdBy(user.tgUserId);

    return {
        history,
        planned,
        venues,
        today: user.today,
        nowTime: user.nowTime,
        hasGroup: isNotEmptyArray(chats),
        chats,
        selfChatId: String(user.tgUserId),
        lastChatId,
        typingHint: created < 3
    } satisfies NewGameData;
});
