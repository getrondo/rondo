import { isDefined } from '@rnw-community/shared';
import { ActionSchema, type DraftSchema } from '@rondo/contracts';
import {
    ActionSummaryService,
    NoticePreviewService,
    ChatService,
    ActionFailedError,
    failureOf,
    type SessionViewInterface,
    PollPostService,
    CommunityService
} from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

import { actionContextFor } from '../../context/action-context';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { showScreen } from '../show-screen';
import { writeState } from '../write-state';

import { confirmScreen } from './game-actions.screens';
import { awaitingOfView, sessionOf, type GameListView } from './game-draft';
import { gameListScreen } from './game-lists';

import type { MenuKey } from '../menu-text';
import type { NewGameData } from '../new-game/draft';
import type { MenuUser } from '../screen.interface';

const encodeAction = Schema.encodeEffect(ActionSchema, { onExcessProperty: 'error' });

export interface ScreenAt {
    readonly messageId: number | null;
    readonly expected: number | null;
}

const saveGameDraft = (user: MenuUser, draft: typeof DraftSchema.cases.game.Type, at: ScreenAt) =>
    writeState(user, { messageId: at.messageId, awaiting: awaitingOfView[draft.view] ?? null, draft }, at.expected);

const placeScreen = Effect.fn('Bot.placeGameScreen')(function* (
    user: MenuUser,
    at: ScreenAt & { readonly revision: number },
    shownId: number
) {
    const dialogService = yield* DialogService;

    if (shownId !== at.messageId) {
        yield* dialogService.moveMessage(user.tgUserId, shownId, at.revision);
    }
});

const withDestination = Effect.fn('Bot.withDestination')(function* (
    user: MenuUser,
    action: Extract<typeof ActionSchema.Type, { _tag: 'announce_session' | 'forward_poll' }>
) {
    const communityService = yield* CommunityService;
    const pollPostService = yield* PollPostService;

    const self = String(user.tgUserId);

    if (action.chatId === self) {
        return action;
    }

    const chats = yield* communityService.postingChatsOf(user.communityId);
    const chat = isDefined(action.chatId) ? chats.find(entry => String(entry.chatId) === action.chatId) : chats[0];

    // Without a group now, a group switched on before the tap must not receive what was shown as private
    if (!isDefined(chat)) {
        return { ...action, chatId: self };
    }

    const placed = {
        ...action,
        chatId: String(chat.chatId),
        topicId: Predicate.isUndefined(action.topicId) ? chat.topicId : action.topicId
    };

    if (placed._tag !== 'forward_poll') {
        return placed;
    }

    const poll = yield* pollPostService.openOf(placed.sessionId);

    return { ...placed, ...Option.match(poll, { onNone: () => ({}), onSome: ({ pollId }) => ({ pollId }) }) };
});

const withPreview = Effect.fn('Bot.withPreview')(function* (user: MenuUser, action: typeof ActionSchema.Type) {
    const noticePreviewService = yield* NoticePreviewService;

    if (action._tag === 'announce_session' || action._tag === 'forward_poll') {
        return yield* withDestination(user, action);
    }

    const context = yield* actionContextFor(user.communityId, user.tgUserId);

    return yield* noticePreviewService.withNotice(action, context);
});

// The poll itself is the preview of a forward: the text of the game may have changed since it was sent
export const showPoll = Effect.fn('Bot.showPoll')(function* (tgUserId: bigint, action: typeof ActionSchema.Type) {
    const chatService = yield* ChatService;
    const pollPostService = yield* PollPostService;

    const poll = action._tag === 'forward_poll' ? yield* pollPostService.openOf(action.sessionId) : Option.none();

    if (Option.isSome(poll)) {
        const { chatId: fromChatId, messageId, sessionId } = poll.value;
        const target = { chatId: tgUserId, topicId: null };
        yield* chatService
            .write({ target, approval: null, content: { _tag: 'forward', fromChatId, messageId, sessionId } })
            .pipe(Effect.catchTag('TelegramApiError', error => ActionFailedError.make({ failure: failureOf(error) })));
    }
});

export const showConfirm = Effect.fn('Bot.showGameConfirm')(function* (
    user: MenuUser,
    proposed: typeof ActionSchema.Type,
    at: ScreenAt,
    notice: string | null = null
) {
    const actionSummaryService = yield* ActionSummaryService;

    const action = yield* withPreview(user, proposed);
    const encoded = yield* encodeAction(action).pipe(Effect.orDie);
    const summary = action._tag === 'announce_session' ? yield* actionSummaryService.describe(action, user.locale, user.communityId) : null;
    const draft: typeof DraftSchema.cases.game.Type = {
        flow: 'game',
        view: 'confirm',
        page: 0,
        sessionId: sessionOf(action),
        action: encoded,
        summary
    };
    const saved = yield* saveGameDraft(user, draft, at);

    if (Option.isNone(saved)) {
        return;
    }

    const screen = yield* confirmScreen(user, action, saved.value.revision, notice);
    const shownId = yield* showScreen(user.chatId, at.messageId, screen);
    yield* placeScreen(user, { ...at, revision: saved.value.revision }, shownId);
    yield* showPoll(user.tgUserId, action);
});

export const showGameList = Effect.fn('Bot.showGameList')(function* (
    user: MenuUser,
    game: SessionViewInterface,
    data: NewGameData,
    list: { readonly view: GameListView; readonly page: number; readonly notice: MenuKey | null; readonly at: ScreenAt }
) {
    const draft: typeof DraftSchema.cases.game.Type = {
        flow: 'game',
        view: list.view,
        page: list.page,
        sessionId: game.id,
        action: null,
        summary: null
    };
    const saved = yield* saveGameDraft(user, draft, list.at);

    if (Option.isNone(saved)) {
        return;
    }

    const shownId = yield* showScreen(user.chatId, list.at.messageId, gameListScreen(user, game, data, list));
    yield* placeScreen(user, { ...list.at, revision: saved.value.revision }, shownId);
});
