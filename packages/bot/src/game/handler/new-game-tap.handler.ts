import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { GameCreationService } from '../service/game-creation.service.ts';
import { GameDraftService } from '../service/game-draft.service.ts';
import { HomeService } from '../service/home.service.ts';
import { ReceiptService } from '../service/receipt.service.ts';
import { applyOp } from '../util/apply-op.util.ts';
import { decodeNewDraft } from '../util/decode-new-draft.util.ts';

import { confirmNewGame } from './confirm-new-game.handler.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { newGameCallback } from '../../@generic/util/new-game-callback.util.ts';

export const newGameTap = Effect.fn('Bot.newGameTap')(function* (
    user: MenuUserInterface,
    tap: NonNullable<ReturnType<typeof newGameCallback.parse>>,
    messageId: number
) {
    const { replyStale } = yield* ReceiptService;
    const { homeScreen } = yield* HomeService;
    const { showScreen } = yield* PrivateChatService;
    const { loadNewGameData } = yield* GameCreationService;
    const { presentNewGame } = yield* GameDraftService;

    const dialogService = yield* DialogService;

    const { revision, op } = tap;
    const state = yield* dialogService.load(user.tgUserId, user.now);
    const draft = state.pipe(Option.flatMap(row => decodeNewDraft(row.draft)));

    if (Option.isNone(state) || Option.isNone(draft) || state.value.messageId !== messageId) {
        return yield* replyStale(user, messageId, revision);
    }

    const row = state.value;
    const sending = op === 'ok' || op === 'sv';
    if (sending && String(row.revision) === revision) {
        return yield* confirmNewGame({ user, row, draft: draft.value, tap: { withPoll: op === 'ok', messageId } });
    }
    if (op === 'x') {
        yield* dialogService.clear(user.tgUserId, { messageId, now: user.now });
        const home = yield* homeScreen(user);
        yield* showScreen(user.chatId, messageId, home);
        return Option.none<string>();
    }
    // A send from an older revision only redraws the current draft
    const data = yield* loadNewGameData(user);
    const next = sending || op === 'redraw' ? draft.value : applyOp(draft.value, tap, data);
    yield* presentNewGame({ user, draft: next, data, at: { messageId, expected: row.revision } });
    return Option.none<string>();
});
