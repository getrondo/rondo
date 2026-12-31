import { text } from '@rondo/core/i18n/messages';
import { TelegramService } from '@rondo/telegram';
import * as Effect from 'effect/Effect';

import type { LocaleEnum } from '@rondo/contracts';
import type { Api } from 'grammy';

type SendOptions = NonNullable<Parameters<Api['sendMessage']>[2]>;
type EditOptions = NonNullable<Parameters<Api['editMessageText']>[3]>;

// Screens and answers go to one person only. A group is written to through writeToChat, with an approval
const onlyPrivate = (chatId: number) => (chatId > 0 ? Effect.void : Effect.die(new Error('not a private chat')));

export const sendPrivate = Effect.fn('Bot.sendPrivate')(function* (chatId: number, body: string, options: SendOptions = {}) {
    const telegram = yield* TelegramService;
    yield* onlyPrivate(chatId);

    return yield* telegram.call('sendMessage', api => api.sendMessage(chatId, body, options));
});

export const editPrivate = Effect.fn('Bot.editPrivate')(function* (
    chatId: number,
    messageId: number,
    body: string,
    options: EditOptions = {}
) {
    const telegram = yield* TelegramService;
    yield* onlyPrivate(chatId);

    return yield* telegram.call('editMessageText', api => api.editMessageText(chatId, messageId, body, options));
});

export const clearPrivateKeyboard = Effect.fn('Bot.clearPrivateKeyboard')(function* (chatId: number, messageId: number) {
    const telegram = yield* TelegramService;
    yield* onlyPrivate(chatId);

    return yield* telegram.call('editMessageReplyMarkup', api =>
        api.editMessageReplyMarkup(chatId, messageId, { reply_markup: { inline_keyboard: [] } })
    );
});

const telegramMessageLimit = 4000;

const confirmationKeyboard = (locale: `${LocaleEnum}`, actionId: string) => ({
    inline_keyboard: [
        [
            { text: text(locale, 'confirm'), callback_data: `act:${actionId}:y` },
            { text: text(locale, 'reject'), callback_data: `act:${actionId}:n` }
        ]
    ]
});

export const sendProposal = Effect.fn('Bot.sendProposal')(function* (
    chatId: number,
    locale: `${LocaleEnum}`,
    proposal: { readonly actionId: string; readonly summary: string }
) {
    yield* sendPrivate(chatId, `${proposal.summary}\n\n${text(locale, 'confirmQuestion')}`.slice(0, telegramMessageLimit), {
        reply_markup: confirmationKeyboard(locale, proposal.actionId)
    });
});

type CardOptions = Pick<SendOptions, 'reply_markup' | 'parse_mode'>;

// A card in the group that only the person who tapped sees. Telegram ties it to the tap, so it needs no approval
export const sendCard = Effect.fn('Bot.sendCard')(function* (chatId: number, queryId: string, body: string, options: CardOptions) {
    const telegram = yield* TelegramService;

    return yield* telegram.call('sendMessage', api =>
        api.sendMessage(chatId, body, { ...options, ephemeral_message_parameters: { callback_query_id: queryId } })
    );
});

export interface CardRef {
    readonly chatId: number;
    readonly tgUserId: number;
    readonly cardId: number;
}

export const editCard = Effect.fn('Bot.editCard')(function* (card: CardRef, body: string, options: EditOptions) {
    const telegram = yield* TelegramService;

    return yield* telegram.call('editEphemeralMessageText', api =>
        api.editEphemeralMessageText(card.chatId, card.tgUserId, card.cardId, body, options)
    );
});

export const closeCard = Effect.fn('Bot.closeCard')(function* (card: CardRef) {
    const telegram = yield* TelegramService;

    return yield* telegram.call('deleteEphemeralMessage', api => api.deleteEphemeralMessage(card.chatId, card.tgUserId, card.cardId));
});
