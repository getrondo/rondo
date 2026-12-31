import { randomUUID } from 'node:crypto';

import { isDefined } from '@rnw-community/shared';

import type { TelegramRecorderInterface } from '../interface/telegram-recorder.interface.ts';

const defaultReply = (method: string, payload: Readonly<Record<string, unknown>>, nextMessageId: number): unknown => {
    if (method === 'sendPoll') {
        return {
            message_id: nextMessageId,
            date: 0,
            chat: { id: payload.chat_id, type: 'supergroup' },
            // Poll ids are primary keys in the shared test database. Message counters restart per test.
            poll: { id: randomUUID() }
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
): TelegramRecorderInterface => {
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
