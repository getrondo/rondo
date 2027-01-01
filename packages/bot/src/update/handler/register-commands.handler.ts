import { isDefined } from '@rnw-community/shared';
import { LocaleEnum } from '@rondo/contracts';
import { TelegramService, adminCommands, memberCommands } from '@rondo/telegram';
import * as Effect from 'effect/Effect';

export const registerCommands = Effect.fn('Bot.registerCommands')(function* (chatId: number, locale: LocaleEnum, isAdmin: boolean) {
    const telegram = yield* TelegramService;
    const commands = isAdmin ? adminCommands[locale] : memberCommands[locale];
    // Telegram gives a language-specific chat registration precedence over the chat default
    for (const language of [...Object.values(LocaleEnum), null]) {
        yield* telegram
            .call('setMyCommands', api =>
                api.setMyCommands([...commands], {
                    scope: { type: 'chat', chat_id: chatId },
                    ...(isDefined(language) ? { language_code: language } : {})
                })
            )
            .pipe(Effect.ignore);
    }
});
