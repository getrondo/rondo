import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { ButtonSchema } from '../schema/button.schema.ts';

import type { TelegramRecorderInterface } from '@rondo/telegram/testing';

const decodeKeyboard = Schema.decodeUnknownOption(Schema.Struct({ inline_keyboard: Schema.Array(Schema.Array(ButtonSchema)) }));

const keyboardOf = (markup: unknown): readonly (readonly (typeof ButtonSchema.Type)[])[] =>
    decodeKeyboard(markup).pipe(
        Option.map(decoded => decoded.inline_keyboard),
        Option.getOrElse(() => [])
    );

const labelsOf = (screen: { readonly buttons: readonly (readonly { readonly text: string }[])[] }) =>
    screen.buttons.flat().map(button => button.text);

const decodeSentPoll = Schema.decodeUnknownOption(Schema.Struct({ poll: Schema.Struct({ id: Schema.String }) }));

const lastPollId = (recorder: TelegramRecorderInterface, chatId: number) =>
    decodeSentPoll(recorder.calls.findLast(call => call.method === 'sendPoll' && call.payload.chat_id === chatId)?.result).pipe(
        Option.map(sent => sent.poll.id),
        Option.getOrElse(() => '')
    );

const pollsTo = (recorder: TelegramRecorderInterface, chatId: number) =>
    recorder.calls.filter(call => call.method === 'sendPoll' && call.payload.chat_id === chatId);

const forwardsTo = (recorder: TelegramRecorderInterface, chatId: number) =>
    recorder.calls.filter(call => call.method === 'forwardMessage' && call.payload.chat_id === chatId);

export const recorded = { keyboardOf, labelsOf, lastPollId, pollsTo, forwardsTo };
