import { isDefined } from '@rnw-community/shared';
import { SessionIdSchema } from '@rondo/contracts';
import { refusedAsNone } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { GameDraftService } from '../../game/service/game-draft.service.ts';
import { GameListService } from '../../game/service/game-list.service.ts';
import { HomeService } from '../../game/service/home.service.ts';
import { postScreen } from '../../record/handler/post-screen.handler.ts';
import { RecordMenuService } from '../../record/service/record-menu.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';

export const navigate = Effect.fn('Bot.navigate')(function* (
    user: MenuUserInterface,
    tap: NonNullable<ReturnType<typeof menuCallback.parse>>,
    messageId: number
) {
    const dialogService = yield* DialogService;
    const { homeScreen } = yield* HomeService;
    const { liveDraftElsewhere, continueNewGame, openNewGame } = yield* GameDraftService;
    const { gameCardPage, gamesScreen, pastGamesScreen } = yield* GameListService;
    const { showScreen } = yield* PrivateChatService;
    const { rulesScreen } = yield* RecordMenuService;

    yield* dialogService.clear(user.tgUserId, { messageId, now: user.now });
    const { screen, id, args } = tap;
    const [page] = args;

    const live = screen === 'ng' ? yield* liveDraftElsewhere(user, messageId) : Option.none();

    if (Option.isSome(live)) {
        yield* showScreen(user.chatId, messageId, {
            text: menuText(user.locale, 'ngLive'),
            keyboard: [
                [{ text: menuText(user.locale, 'ngContinue'), callback_data: menuCallback.build('ngc') }],
                [{ text: menuText(user.locale, 'ngRestart'), callback_data: menuCallback.build('ngn') }]
            ]
        });

        return Option.none<string>();
    }

    if (screen === 'ngc') {
        yield* continueNewGame(user, messageId);

        return Option.none<string>();
    }

    if (screen === 'ng' || screen === 'ngn') {
        yield* openNewGame(user, messageId);

        return Option.none<string>();
    }

    if (screen === 'g') {
        const sessionId = fromShortId(id, SessionIdSchema);

        if (!isDefined(sessionId)) {
            return Option.some(menuText(user.locale, 'stale'));
        }

        const card = yield* gameCardPage(user, sessionId, { page: Number(page ?? '0') || 0 }).pipe(refusedAsNone);

        if (Option.isNone(card)) {
            return Option.some(menuText(user.locale, 'unknownGame'));
        }

        yield* showScreen(user.chatId, messageId, card.value);

        return Option.none<string>();
    }

    if (['rp', 'rs', 'rt', 'rr'].includes(screen)) {
        const sessionId = fromShortId(id, SessionIdSchema);

        if (!isDefined(sessionId)) {
            return Option.some(menuText(user.locale, 'stale'));
        }

        const opened = yield* screen === 'rr'
            ? rulesScreen(user, sessionId, args)
            : postScreen({ user, sessionId, op: screen, place: page });
        yield* showScreen(user.chatId, messageId, opened);

        return Option.none<string>();
    }

    const screens: Readonly<Record<string, typeof homeScreen>> = { gl: gamesScreen, gp: pastGamesScreen };
    const shown = yield* (screens[screen] ?? homeScreen)(user);
    yield* showScreen(user.chatId, messageId, shown);

    return Option.none<string>();
});
