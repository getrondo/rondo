import { isDefined } from '@rnw-community/shared';
import { resolveLocale } from '@rondo/contracts';
import { TelegramAccountService } from '@rondo/core';
import { type CallbackQueryType, TelegramService } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { failureText } from '../../@generic/util/failure-text.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';

import { handleMenuTap } from './handle-menu-tap.handler.ts';

import type { parseMenuTap } from '../../@generic/util/parse-menu-tap.util.ts';

export const handleMenuCallback = Effect.fn('Bot.handleMenuCallback')(function* (
    query: CallbackQueryType,
    tap: NonNullable<ReturnType<typeof parseMenuTap>>,
    { chat: { id: chatId }, message_id: messageId }: NonNullable<CallbackQueryType['message']>
) {
    const { menuUserOf, showScreen } = yield* PrivateChatService;

    const dialogService = yield* DialogService;
    const telegramAccountService = yield* TelegramAccountService;

    const telegram = yield* TelegramService;
    const user = yield* menuUserOf(query.from);
    yield* telegramAccountService.rememberLanguage(BigInt(query.from.id), query.from.language_code);
    const answer = (toast: string | undefined) =>
        telegram
            .call('answerCallbackQuery', api => api.answerCallbackQuery(query.id, isDefined(toast) ? { text: toast } : {}))
            .pipe(Effect.ignore);

    if (Option.isNone(user)) {
        const revoked = menuText(resolveLocale(query.from.language_code), 'revoked');
        yield* dialogService.clear(BigInt(query.from.id));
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
