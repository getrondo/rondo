import { ConversationService } from '@rondo/assistant';
import { TelegramService, adminCommands } from '@rondo/telegram';
import * as Effect from 'effect/Effect';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { GameDraftService } from '../../game/service/game-draft.service.ts';
import { GameListService } from '../../game/service/game-list.service.ts';
import { HomeService } from '../../game/service/home.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';

export const runCommand = Effect.fn('Bot.runCommand')(function* (user: MenuUserInterface, command: string, firstName: string) {
    const dialogService = yield* DialogService;
    const { openNewGame } = yield* GameDraftService;
    const { sendPrivate, showScreen } = yield* PrivateChatService;
    const { homeScreen, startScreen } = yield* HomeService;
    const { gamesScreen } = yield* GameListService;

    const conversation = yield* ConversationService;
    const telegram = yield* TelegramService;

    if (command === 'newgame') {
        yield* openNewGame(user, null);

        return;
    }

    yield* dialogService.clear(user.tgUserId);

    if (command === 'reset') {
        yield* conversation.clear(user.tgUserId);
        yield* sendPrivate(user.chatId, '🧹');

        return;
    }

    const page = command === 'games' ? gamesScreen : homeScreen;
    const shown = yield* command === 'start' || command === 'help' ? startScreen(user, firstName) : page(user);
    yield* showScreen(user.chatId, null, shown);
    yield* telegram
        .call('setMyCommands', api => api.setMyCommands([...adminCommands[user.locale]], { scope: { type: 'chat', chat_id: user.chatId } }))
        .pipe(Effect.ignore);
});
