import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { recorded } from '../constant/recorded.constant.ts';

import { deliver } from './deliver.util.ts';

import type { TelegramRecorderInterface } from '@rondo/telegram/testing';

const decodeText = Schema.decodeUnknownOption(Schema.Struct({ text: Schema.String }));

const textOf = (payload: unknown): string => Option.match(decodeText(payload), { onNone: () => '', onSome: ({ text }) => text });

const decodeRich = Schema.decodeUnknownOption(Schema.Struct({ html: Schema.String }));

let nextQuery = 0;

// What the group sees of a game, and what one player sees in a card of their own
export const gameGroup = (recorder: TelegramRecorderInterface, chatId: number) => {
    const chat = { id: chatId, type: 'supergroup' as const, title: 'Games' };
    const calls = (methods: readonly string[]) =>
        recorder.calls.filter(call => call.payload.chat_id === chatId && methods.includes(call.method) && isDefined(call.result));
    const shownBy = (methods: readonly string[]) => {
        const call = calls(methods).at(-1);
        const rich = decodeRich(call?.payload.rich_message).pipe(Option.map(({ html }) => html));

        return {
            text: Option.getOrElse(rich, () => textOf(call?.payload)),
            buttons: recorded.keyboardOf(call?.payload.reply_markup).flat()
        };
    };
    const post = () => shownBy(['sendRichMessage', 'editMessageText']);
    const card = () => shownBy(['sendMessage', 'editEphemeralMessageText']);
    const toast = () => textOf(recorder.calls.findLast(({ method }) => method === 'answerCallbackQuery')?.payload);
    const press = (playerId: number, data: string, isCard: boolean) => {
        nextQuery += 1;

        return deliver({
            callback_query: {
                id: `group-${nextQuery}`,
                from: { id: playerId, is_bot: false, first_name: `P${playerId}`, language_code: 'uk' },
                chat_instance: 'group',
                data,
                message: { message_id: 7, date: 0, chat, ...(isCard ? { ephemeral_message_id: 5 } : {}) }
            }
        });
    };
    const find = (shown: ReturnType<typeof post>, label: string) =>
        Effect.fromNullishOr(shown.buttons.find(button => button.text.includes(label))?.callback_data).pipe(
            Effect.mapError(() => new Error(`no "${label}" in ${shown.buttons.map(({ text }) => text).join(' | ')}`)),
            Effect.orDie
        );

    return {
        post,
        card,
        toast,
        press,
        posts: () => calls(['sendRichMessage']).length,
        tap: (playerId: number, label: string) => find(post(), label).pipe(Effect.flatMap(data => press(playerId, data, false))),
        tapCard: (playerId: number, label: string) => find(card(), label).pipe(Effect.flatMap(data => press(playerId, data, true)))
    };
};
