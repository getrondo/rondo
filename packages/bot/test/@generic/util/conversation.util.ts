import { isDefined, isNumber } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { recorded } from '../constant/recorded.constant.ts';
import { updates } from '../constant/updates.constant.ts';

import { adminNumbered } from './admin-numbered.util.ts';
import { deliver } from './deliver.util.ts';

import type { PersonInterface } from '../interface/person.interface.ts';
import type { ButtonSchema } from '../schema/button.schema.ts';
import type { TelegramRecorderInterface } from '@rondo/telegram/testing';

const decodeSent = Schema.decodeUnknownOption(Schema.Struct({ message_id: Schema.Int }));

interface ShownMessage {
    readonly id: number;
    readonly text: string;
    readonly buttons: readonly (readonly (typeof ButtonSchema.Type)[])[];
}

const buttonsOf = (message: ShownMessage) => message.buttons.flat();

const find = (label: string, message: ShownMessage) =>
    buttonsOf(message).find(button => button.text === label) ?? buttonsOf(message).find(button => button.text.includes(label));

export const conversation = (recorder: TelegramRecorderInterface, person: PersonInterface | number, languageCode?: string) => {
    const user = isNumber(person) ? adminNumbered(person, languageCode) : person;
    const chat = { id: user.id, type: 'private' as const, first_name: user.first_name };
    const messages = () => {
        const shown = new Map<number, ShownMessage>();
        let last: number | null = null;

        for (const call of recorder.calls.filter(entry => entry.payload.chat_id === user.id && isDefined(entry.result))) {
            const id =
                call.method === 'sendMessage'
                    ? decodeSent(call.result).pipe(
                          Option.map(sent => sent.message_id),
                          Option.getOrElse(() => 0)
                      )
                    : Number(call.payload.message_id);

            if (call.method === 'sendMessage' || call.method === 'editMessageText') {
                shown.set(id, { id, text: String(call.payload.text), buttons: recorded.keyboardOf(call.payload.reply_markup) });
                last = id;
            }
        }

        return { shown, last };
    };
    const screen = (): ShownMessage => {
        const { shown, last } = messages();

        return shown.get(last ?? 0) ?? { id: 0, text: '', buttons: [] };
    };
    let inputs = 0;
    const pressed: string[] = [];
    const press = (message: ShownMessage, data: string) =>
        deliver({
            callback_query: {
                id: `cb-${pressed.push(`cb-${updates.current + 1}`) && updates.current + 1}`,
                from: user,
                chat_instance: 'private',
                data,
                message: { message_id: message.id, date: 0, chat }
            }
        });

    return {
        screen,
        seen: () => [...messages().shown.values()].toSorted((left, right) => left.id - right.id),
        labels: () => screen().buttons.map(row => row.map(button => button.text)),
        taps: () => pressed.length + inputs,
        type: (text: string) => {
            // Telegram's command menu takes one tap to open and one to choose a command
            inputs += text.startsWith('/') ? 2 : 1;
            return deliver({ message: { message_id: updates.current, date: 0, chat, from: user, text } });
        },
        location: (latitude: number, longitude: number) =>
            deliver({ message: { message_id: updates.current, date: 0, chat, from: user, location: { latitude, longitude } } }),
        tap: (label: string) =>
            Effect.gen(function* () {
                const message = screen();
                const button = find(label, message);

                if (!isDefined(button?.callback_data)) {
                    return yield* Effect.die(
                        new Error(`no button "${label}" in ${JSON.stringify(message.buttons.map(row => row.map(entry => entry.text)))}`)
                    );
                }

                return yield* press(message, button.callback_data);
            }),
        tapOn: (message: ShownMessage, label: string) => press(message, find(label, message)?.callback_data ?? 'm:gone'),
        press: (data: string) => press(screen(), data),
        tidy: () => {
            const answered = new Set(
                recorder.calls.filter(call => call.method === 'answerCallbackQuery').map(call => call.payload.callback_query_id)
            );
            const data = recorder.calls.flatMap(call =>
                recorded
                    .keyboardOf(call.payload.reply_markup)
                    .flat()
                    .map(button => button.callback_data ?? '')
            );

            return { unanswered: pressed.filter(id => !answered.has(id)), oversized: data.filter(entry => Buffer.byteLength(entry) > 64) };
        }
    };
};
