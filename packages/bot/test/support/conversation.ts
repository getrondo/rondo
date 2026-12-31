import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { handleUpdate } from '../../src/handle-update';

import type { TelegramRecorderInterface } from '@rondo/telegram/testing';
import type { Update } from 'grammy/types';

const Button = Schema.Struct({
    text: Schema.String,
    callback_data: Schema.optionalKey(Schema.String),
    url: Schema.optionalKey(Schema.String)
});
const decodeKeyboard = Schema.decodeUnknownOption(Schema.Struct({ inline_keyboard: Schema.Array(Schema.Array(Button)) }));
const decodeSentPoll = Schema.decodeUnknownOption(Schema.Struct({ poll: Schema.Struct({ id: Schema.String }) }));
const decodeSent = Schema.decodeUnknownOption(Schema.Struct({ message_id: Schema.Int }));

interface ShownMessage {
    readonly id: number;
    readonly text: string;
    readonly buttons: readonly (readonly (typeof Button.Type)[])[];
}

export interface Person {
    readonly id: number;
    readonly is_bot: false;
    readonly first_name: string;
    readonly language_code?: string;
}

let nextUpdateId = 50_000;

export const startUpdatesAt = (updateId: number) =>
    Effect.sync(() => {
        nextUpdateId = updateId;
    });

export const keyboardOf = (markup: unknown): readonly (readonly (typeof Button.Type)[])[] =>
    decodeKeyboard(markup).pipe(
        Option.map(decoded => decoded.inline_keyboard),
        Option.getOrElse(() => [])
    );

export const deliver = (body: Omit<Update, 'update_id'> & { readonly update_id?: number }) => {
    nextUpdateId += 1;

    return handleUpdate({ update_id: nextUpdateId, ...body }).pipe(Effect.flatMap(Option.getOrElse(() => Effect.void)));
};

export const conversation = (recorder: TelegramRecorderInterface, user: Person) => {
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
                shown.set(id, { id, text: String(call.payload.text), buttons: keyboardOf(call.payload.reply_markup) });
                last = id;
            }
        }

        return { shown, last };
    };
    const screen = (): ShownMessage => {
        const { shown, last } = messages();

        return shown.get(last ?? 0) ?? { id: 0, text: '', buttons: [] };
    };
    const buttonsOf = (message: ShownMessage) => message.buttons.flat();
    const find = (label: string, message: ShownMessage) =>
        buttonsOf(message).find(button => button.text === label) ?? buttonsOf(message).find(button => button.text.includes(label));
    const pressed: string[] = [];
    const press = (message: ShownMessage, data: string) =>
        deliver({
            callback_query: {
                id: `cb-${pressed.push(`cb-${nextUpdateId + 1}`) && nextUpdateId + 1}`,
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
        type: (text: string) => deliver({ message: { message_id: nextUpdateId, date: 0, chat, from: user, text } }),
        location: (latitude: number, longitude: number) =>
            deliver({ message: { message_id: nextUpdateId, date: 0, chat, from: user, location: { latitude, longitude } } }),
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
                keyboardOf(call.payload.reply_markup)
                    .flat()
                    .map(button => button.callback_data ?? '')
            );

            return { unanswered: pressed.filter(id => !answered.has(id)), oversized: data.filter(entry => Buffer.byteLength(entry) > 64) };
        }
    };
};

export const labelsOf = (screen: { readonly buttons: readonly (readonly { readonly text: string }[])[] }) =>
    screen.buttons.flat().map(button => button.text);

export const lastPollId = (recorder: TelegramRecorderInterface, chatId: number) =>
    decodeSentPoll(recorder.calls.findLast(call => call.method === 'sendPoll' && call.payload.chat_id === chatId)?.result).pipe(
        Option.map(sent => sent.poll.id),
        Option.getOrElse(() => '')
    );

export const walkManual = (admin: ReturnType<typeof conversation>, labels: readonly string[]) =>
    Effect.all(
        labels.map(label => admin.tap(label)),
        { concurrency: 1 }
    );

export const pollsTo = (recorder: TelegramRecorderInterface, chatId: number) =>
    recorder.calls.filter(call => call.method === 'sendPoll' && call.payload.chat_id === chatId);

export const forwardsTo = (recorder: TelegramRecorderInterface, chatId: number) =>
    recorder.calls.filter(call => call.method === 'forwardMessage' && call.payload.chat_id === chatId);

export const unknownCardPoll = (recorder: TelegramRecorderInterface, admin: ReturnType<typeof conversation>) =>
    Effect.gen(function* () {
        yield* walkManual(admin, ['🛠 З нуля', 'Сб 28.11', 'Park Field', '18:30', 'Макс. 18', '💾 Зберегти без опитування']);
        yield* admin.tap('📣 Надіслати в «Games»');
        recorder.failures.set('sendPoll', new Error('socket hang up'));
        yield* admin.tap('✅ Надіслати в «Games»');
        recorder.failures.delete('sendPoll');
    });

export const groupPoll = (id: string, question: string, answers: readonly string[]) => ({
    id,
    question,
    options: answers.map(text => ({ text, voter_count: 0, persistent_id: text })),
    total_voter_count: 0,
    is_closed: false,
    is_anonymous: false,
    type: 'regular' as const,
    allows_multiple_answers: false,
    allows_revoting: true,
    members_only: false
});
