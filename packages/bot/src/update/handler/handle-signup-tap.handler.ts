import { isDefined } from '@rnw-community/shared';
import { SessionService, SignupPreferenceService, SignupNoticeService, TelegramAccountService } from '@rondo/core';
import { TelegramService } from '@rondo/telegram';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { signupScreen } from '../../@generic/screen/signup.screen.ts';
import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { signupLabel } from '../../@generic/util/signup-label.util.ts';
import { GameListService } from '../../game/service/game-list.service.ts';
import { rosterChanged } from '../../notice/handler/roster-changed.handler.ts';
import { SignupDeliveryService } from '../../notice/service/signup-delivery.service.ts';

import type { signupCallback } from '../../@generic/util/signup-callback.util.ts';
import type { LocaleEnum } from '@rondo/contracts';

export const handleSignupTap = Effect.fn('Bot.handleSignupTap')(function* (
    tap: NonNullable<ReturnType<typeof signupCallback.parse>>,
    locale: LocaleEnum,
    { chatId, messageId, queryId }: { readonly queryId: string; readonly chatId: number; readonly messageId: number }
) {
    const { greeting, edit, invite } = yield* SignupDeliveryService;
    const preferences = yield* SignupPreferenceService;
    const notices = yield* SignupNoticeService;
    const tgUserId = BigInt(chatId);
    const now = yield* DateTime.nowAsDate;
    const telegram = yield* TelegramService;
    const { menuUserOf } = yield* PrivateChatService;
    const answer = (message?: string) =>
        telegram
            .call('answerCallbackQuery', api => api.answerCallbackQuery(queryId, isDefined(message) ? { text: message } : {}))
            .pipe(Effect.ignore);
    if (tap.op === 'preference' || tap.op === 'open' || tap.op === 'memories') {
        if (tap.op === 'memories') {
            if (!(yield* (yield* TelegramAccountService).setMemories(tgUserId, tap.enabled))) {
                return yield* answer(menuText(locale, 'revoked'));
            }
            yield* answer(menuText(locale, tap.enabled ? 'memoriesOn' : 'memoriesOff'));
        } else if (tap.op === 'preference') {
            if (!(yield* preferences.set(tgUserId, tap))) {
                return yield* answer(menuText(locale, 'revoked'));
            }
            const copy = signupLabel(locale, tap.day);
            yield* answer(tap.enabled ? copy.enabled : copy.disabled);
            if (tap.resume) {
                return yield* edit(chatId, messageId, { text: copy.resumed, keyboard: [] });
            }
        } else {
            yield* answer();
        }
        const user = yield* menuUserOf({ id: chatId }, locale);
        const screen = yield* greeting(tgUserId, locale, { selected: tap.communityId, admin: Option.isSome(user) });
        return yield* edit(chatId, messageId, screen);
    }
    const { sessionId, op } = tap;
    if (op === 'ask') {
        const user = yield* menuUserOf({ id: chatId }, locale, { sessionId });
        const game = yield* (yield* SessionService).get(sessionId);
        if (Option.isNone(user) || Option.isNone(game) || user.value.communityId !== game.value.communityId) {
            return yield* answer(menuText(locale, 'revoked'));
        }
        yield* answer();
        const sent = yield* invite(sessionId, { tgUserId, count: tap.count }, now);
        const text = signupScreen.invited(locale, sent);
        const screen = tap.card
            ? yield* (yield* GameListService).gameCardPage(user.value, sessionId, { header: { text, saysPoll: false } })
            : signupScreen.result(locale, game.value, text);
        return yield* edit(chatId, messageId, screen);
    }
    const result = yield* notices.answer(sessionId, { tgUserId, messageId, op, now }).pipe(
        Effect.tap(change =>
            change?.status === 'joined' || change?.status === 'skipped'
                ? rosterChanged({ sessionId, promoted: change.promoted }, now)
                : Effect.void
        ),
        Effect.uninterruptible
    );
    if (!isDefined(result)) {
        return yield* answer(menuText(locale, 'signupExpired'));
    }
    yield* answer();
    return yield* edit(chatId, messageId, signupScreen.answer(locale, result));
});
