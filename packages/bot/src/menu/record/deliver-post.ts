import { isDefined } from '@rnw-community/shared';
import { groupLocaleOf, linkedChatsOf, mainGroupOf } from '@rondo/core/community/community.repository';
import { ActionFailedError } from '@rondo/core/error/action-failed.error';
import { gamePosts, postRowOf } from '@rondo/core/record/deliver-post';
import { loadGame } from '@rondo/core/record/game-record.service';
import { audienceOf } from '@rondo/core/signups/audience';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { boardLinkOf } from '../../board/board-links';

import { recordPost } from './record-post';

// The group that has the post or may have it, else the one that got the poll of this game, otherwise the main one
export const postTargetOf = Effect.fn('Bot.postTargetOf')(function* (communityId: string, sessionId: string) {
    const linked = yield* linkedChatsOf(communityId);
    const row = yield* postRowOf(sessionId);
    const holder = row?.status === 'refused' ? null : linked.find(({ chatId }) => chatId === row?.chatId);

    if (isDefined(row) && isDefined(holder)) {
        return { ...holder, topicId: row.topicId };
    }

    const chats = linked.filter(({ isPosting }) => isPosting);
    const polled = yield* audienceOf(sessionId);
    const audience = new Set(polled.map(({ chatId }) => chatId));
    const main = yield* mainGroupOf(communityId);
    const own = chats.find(({ chatId }) => audience.has(chatId));
    const target = own ?? chats.find(({ chatId }) => Option.exists(main, group => group.chatId === chatId));

    return isDefined(target) ? target : yield* ActionFailedError.make({ failure: { code: 'no_group' } });
});

export type PostTarget = Effect.Success<ReturnType<typeof postTargetOf>>;

const renderRecord = Effect.fn('Bot.renderRecord')(function* (sessionId: string) {
    const view = yield* loadGame(sessionId);
    const locale = yield* groupLocaleOf(view.game.communityId);
    const boardLink = yield* boardLinkOf(sessionId);

    return { communityId: view.game.communityId, content: recordPost(locale, view, boardLink), refreshAt: null };
});

export const { publishPost, refreshPost } = gamePosts('record', renderRecord);
