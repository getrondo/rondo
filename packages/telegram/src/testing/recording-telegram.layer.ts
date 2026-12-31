import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import { Api, GrammyError } from 'grammy';

import { Telegram, makeTelegramClient } from '../service/telegram.service';

interface RecordedCall {
    readonly method: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly result?: unknown;
}

export interface TelegramRecorder {
    readonly calls: RecordedCall[];
    readonly failures: Map<string, Error>;
    readonly reply: (method: string, payload: Readonly<Record<string, unknown>>) => unknown;
}

const defaultReply = (method: string, payload: Readonly<Record<string, unknown>>, nextMessageId: number): unknown => {
    if (method === 'sendPoll') {
        return {
            message_id: nextMessageId,
            date: 0,
            chat: { id: payload.chat_id, type: 'supergroup' },
            poll: { id: `poll-${nextMessageId}` }
        };
    }

    if (method === 'getChat') {
        return { id: payload.chat_id, type: 'supergroup', title: 'Games' };
    }

    if (method === 'stopPoll') {
        return { id: `stopped-${nextMessageId}`, total_voter_count: 0, is_closed: true };
    }

    return method.startsWith('send') || method === 'forwardMessage'
        ? { message_id: nextMessageId, date: 0, chat: { id: payload.chat_id, type: 'private' } }
        : true;
};

export const makeRecorder = (
    reply?: (method: string, payload: Readonly<Record<string, unknown>>, fallback: () => unknown) => unknown
): TelegramRecorder => {
    let nextMessageId = 1000;
    return {
        calls: [],
        failures: new Map(),
        reply: (method, payload) => {
            nextMessageId += 1;
            const fallback = () => defaultReply(method, payload, nextMessageId);
            return isDefined(reply) ? reply(method, payload, fallback) : fallback();
        }
    };
};

export const refusal = (method: string, description: string, errorCode = 400, retryAfter?: number): GrammyError =>
    new GrammyError(
        `Call to '${method}' failed!`,
        { ok: false, error_code: errorCode, description, ...(isDefined(retryAfter) ? { parameters: { retry_after: retryAfter } } : {}) },
        method,
        {}
    );

export const recordingTelegramLayer = (recorder: TelegramRecorder): Layer.Layer<Telegram> =>
    Layer.effect(
        Telegram,
        Effect.sync(() => {
            const api = new Api('0:test');
            // Synthetic replies are partial Bot API objects, so intercept the transport before grammY types the response
            const raw = new Proxy(api.raw, {
                get:
                    (_target, method: string) =>
                    async (payload: Readonly<Record<string, unknown>> = {}) => {
                        const recorded = { ...payload };
                        const failure = recorder.failures.get(method);

                        if (isDefined(failure)) {
                            recorder.calls.push({ method, payload: recorded });

                            return await Promise.reject(failure);
                        }

                        const result = recorder.reply(method, recorded);
                        recorder.calls.push({ method, payload: recorded, result });

                        return result;
                    }
            });

            return makeTelegramClient(Object.assign(api, { raw }));
        })
    );
