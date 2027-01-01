import { isDefined } from '@rnw-community/shared';
import { type LocaleEnum, SessionIdSchema } from '@rondo/contracts';
import { TelegramAccountService } from '@rondo/core';
import { type CallbackQueryType, TelegramService } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { languageScreen } from '../../@generic/screen/language.screen.ts';
import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { isLocale } from '../../@generic/type-guard/is-locale.type-guard.ts';
import { failureText } from '../../@generic/util/failure-text.util.ts';
import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { HomeService } from '../../game/service/home.service.ts';
import { SignupDeliveryService } from '../../notice/service/signup-delivery.service.ts';

import { handleMenuTap } from './handle-menu-tap.handler.ts';
import { registerCommands } from './register-commands.handler.ts';

import type { parseMenuTap } from '../../@generic/util/parse-menu-tap.util.ts';

export const handleMenuCallback = Effect.fn('Bot.handleMenuCallback')(function* (
    query: CallbackQueryType,
    tap: NonNullable<ReturnType<typeof parseMenuTap>>,
    {
        message: {
            chat: { id: chatId },
            message_id: messageId
        },
        locale
    }: { readonly message: NonNullable<CallbackQueryType['message']>; readonly locale: LocaleEnum }
) {
    const { menuUserOf, showScreen } = yield* PrivateChatService;

    const dialogService = yield* DialogService;
    const telegramAccountService = yield* TelegramAccountService;

    const telegram = yield* TelegramService;
    const { homeScreen } = yield* HomeService;
    const requested = tap.family === 'o' ? tap.communityId : null;
    const resume = tap.family === 'm' && tap.screen === 'offers';
    const target = resume ? tap.id : requested;
    const game = tap.family === 'c' || (tap.family === 'm' && ['g', 'rr', 'rp', 'rs', 'rt'].includes(tap.screen));
    const teamSession = tap.family === 't' ? tap.tap?.sessionId : null;
    const sessionId = game ? fromShortId(tap.id, SessionIdSchema) : (teamSession ?? null);
    const dialog = tap.family === 'n' || (tap.family === 'c' && tap.op === 'ok') || (tap.family === 'm' && tap.screen === 'ngc');
    const user = yield* menuUserOf(query.from, locale, { requested: target, sessionId, dialog });
    const answer = (toast?: string) =>
        telegram
            .call('answerCallbackQuery', api => api.answerCallbackQuery(query.id, isDefined(toast) ? { text: toast } : {}))
            .pipe(Effect.ignore);

    if (tap.family === 'm' && tap.screen === 'language') {
        yield* dialogService.stopAwaiting(BigInt(query.from.id));
        const choice = tap.id;
        if (!isLocale(choice)) {
            yield* showScreen(chatId, messageId, languageScreen(locale));
            yield* answer();
            return;
        }

        yield* telegramAccountService.chooseLanguage(BigInt(query.from.id), choice);
        const { greeting } = yield* SignupDeliveryService;
        const screen = Option.isSome(user)
            ? yield* homeScreen({ ...user.value, locale: choice })
            : yield* greeting(BigInt(query.from.id), choice);
        yield* showScreen(chatId, messageId, screen);
        yield* answer();
        yield* registerCommands(chatId, choice, Option.isSome(user));
        return;
    }

    if (Option.isNone(user)) {
        const revoked = menuText(locale, 'revoked');
        if (!isDefined(target)) {
            yield* dialogService.clear(BigInt(query.from.id));
        }
        yield* answer(revoked);
        yield* showScreen(chatId, messageId, { text: revoked, keyboard: [] });

        return;
    }

    const toast = yield* handleMenuTap(user.value, tap, messageId).pipe(
        Effect.catchTag('ActionFailedError', error =>
            Effect.gen(function* () {
                const { text: reason } = failureText(user.value.locale, error.failure);
                yield* showScreen(chatId, messageId, {
                    text: reason,
                    keyboard: [
                        [
                            { text: menuText(user.value.locale, 'games'), callback_data: menuCallback.build('gl') },
                            { text: menuText(user.value.locale, 'home_'), callback_data: menuCallback.build('h') }
                        ]
                    ]
                });

                return Option.fromNullishOr(reason);
            })
        )
    );
    yield* answer(Option.getOrUndefined(toast));
});
