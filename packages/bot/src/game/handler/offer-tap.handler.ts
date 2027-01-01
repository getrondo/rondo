import { isDefined } from '@rnw-community/shared';
import { quoted, GroupSettingsService } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { dayLabel } from '../../@generic/util/day-label.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { offerReceipt } from '../screen/offer-receipt.screen.ts';
import { GameCreationService } from '../service/game-creation.service.ts';
import { GameDraftService } from '../service/game-draft.service.ts';
import { decodeNewDraft } from '../util/decode-new-draft.util.ts';

import { confirmNewGame } from './confirm-new-game.handler.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { offerCallback } from '../../@generic/util/offer-callback.util.ts';

export const offerTap = Effect.fn('Bot.offerTap')(function* (
    user: MenuUserInterface,
    tap: NonNullable<ReturnType<typeof offerCallback.parse>>,
    messageId: number
) {
    const settings = yield* GroupSettingsService;
    const dialogs = yield* DialogService;
    const { showScreen } = yield* PrivateChatService;
    const { loadNewGameData } = yield* GameCreationService;
    const { presentNewGame } = yield* GameDraftService;
    const { op, startsAt } = tap;
    const { locale } = user;
    if (!(yield* settings.isApproverOf(user.tgUserId, tap.communityId))) {
        return Option.some(menuText(user.locale, 'revoked'));
    }
    const input = yield* dialogs.takeOffer(user, startsAt, op);
    if (!isDefined(input)) {
        return Option.some(menuText(user.locale, 'stale'));
    }
    if (op === 'mute') {
        const confirmation = isDefined(user.communityName)
            ? menuText(locale, 'offerMutedGroup', { group: quoted(locale, user.communityName) })
            : menuText(locale, 'offerMuted');
        const receipt = offerReceipt(user, escapeHtml(confirmation));
        yield* showScreen(user.chatId, messageId, receipt);
        return Option.none<string>();
    }
    if (startsAt <= user.now) {
        yield* showScreen(user.chatId, messageId, {
            text: menuText(locale, 'offerExpired'),
            keyboard: [[{ text: menuText(locale, 'home_'), callback_data: menuCallback.build('h') }]]
        });
        return Option.none<string>();
    }
    const { draft, expected } = input;
    if (op === 'ok') {
        return yield* confirmNewGame({
            user,
            draft,
            tap: { messageId, withPoll: true, offerAt: startsAt }
        });
    }
    if (isDefined(expected)) {
        const data = yield* loadNewGameData(user);
        const saved = yield* presentNewGame({ user, draft, data, at: { messageId, expected, offerAt: startsAt } });
        if (saved) {
            return Option.none<string>();
        }
    }
    const state = yield* dialogs.load(user.tgUserId, user.now);
    const current = state.pipe(
        Option.flatMap(row => decodeNewDraft(row.draft)),
        Option.getOrNull
    );
    if (!isDefined(current?.localDate)) {
        return Option.some(menuText(locale, 'offerBusy'));
    }
    const day = dayLabel(locale, current.localDate);
    const menu = quoted(locale, menuText(locale, 'home_'));
    const key = current.view === 'main' && !isDefined(current.rule) ? 'offerBusyMenu' : 'offerBusyDay';
    return Option.some(menuText(locale, key, { day, menu }));
});
