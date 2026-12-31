import { describe, expect, it } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as TestClock from 'effect/testing/TestClock';

import { maxWaitInTransaction, TelegramService, type CallOptionsInterface } from '../../src/index.ts';
import { makeRecorder, recordingTest, recordTelegram, refusal } from '../../src/testing.ts';

const failWith = (error: Error) =>
    recordTelegram(function* ({ recorder }) {
        recorder.failures.set('sendPoll', error);
        const telegram = yield* TelegramService;

        return yield* Effect.flip(telegram.call('sendPoll', api => api.sendPoll(1, '?', ['+', '-'])));
    });

describe('telegram failures', () => {
    it.effect('isolates calls, failures and message ids between recorders', () =>
        Effect.gen(function* () {
            const send = recordTelegram(function* ({ recorder }) {
                const client = yield* TelegramService;
                const message = yield* client.call('sendMessage', api => api.sendMessage(1, 'hi'));

                return { recorder, message };
            });
            const first = yield* send;
            first.recorder.failures.set('sendMessage', new Error('offline'));
            const second = yield* send;

            expect(second.message.message_id).toBe(first.message.message_id);
            expect(first.recorder.calls).toHaveLength(1);
            expect(second.recorder.calls).toHaveLength(1);
        })
    );

    it.effect('keeps poll ids distinct when tests share a database', () =>
        Effect.gen(function* () {
            const send = recordTelegram(function* () {
                const client = yield* TelegramService;
                return yield* client.call('sendPoll', api => api.sendPoll(1, '?', ['+', '-']));
            });
            const first = yield* send;
            const second = yield* send;

            expect(first.poll.id).not.toBe(second.poll.id);
        })
    );

    it.effect('knows a refusal from an unknown result', () =>
        Effect.gen(function* () {
            const refused = yield* failWith(refusal('sendPoll', 'Bad Request: not enough rights'));
            const broken = yield* failWith(refusal('sendPoll', 'Internal Server Error', { error_code: 500 }));
            const silent = yield* failWith(new Error("Request to 'sendPoll' timed out after 10 seconds"));

            expect(refused.isUncertain).toBe(false);
            expect(refused.description).toContain('not enough rights');
            expect(broken.isUncertain).toBe(true);
            expect(silent.isUncertain).toBe(true);
        })
    );
});

const sendAfter = (
    failures: Error[],
    wait: '0 seconds' | '3 seconds' | '10 seconds',
    { method = 'sendMessage', options }: { readonly method?: string; readonly options?: CallOptionsInterface } = {}
) => {
    const record = recordingTest(() => ({
        recorder: makeRecorder(() => {
            const failure = failures.shift();

            if (isDefined(failure)) {
                throw failure;
            }

            return true;
        })
    }));
    const attempts = failures.length;

    return record(function* () {
        const telegram = yield* TelegramService;
        const fiber = yield* Effect.forkChild(Effect.exit(telegram.call(method, api => api.sendMessage(1, 'hi'), options)));
        yield* TestClock.adjust(wait);
        const exit = yield* Fiber.join(fiber);

        return { isSent: Exit.isSuccess(exit), tries: attempts - failures.length };
    });
};
const limited = (seconds?: number) =>
    refusal('sendMessage', 'Too Many Requests', {
        error_code: 429,
        ...(isDefined(seconds) ? { parameters: { retry_after: seconds } } : {})
    });

describe('telegram rate limit', () => {
    it.effect('waits as long as Telegram asks and sends again', () =>
        Effect.gen(function* () {
            const sent = yield* sendAfter([limited(3)], '3 seconds');
            expect(sent.isSent).toBe(true);
        })
    );

    it.effect('does not wait past 10 seconds in total, nor without a wait time', () =>
        Effect.gen(function* () {
            const tooLong = yield* sendAfter([limited(11)], '0 seconds');
            expect(tooLong).toEqual({ isSent: false, tries: 1 });
            const noWait = yield* sendAfter([limited()], '0 seconds');
            expect(noWait).toEqual({ isSent: false, tries: 1 });
            const total = yield* sendAfter([limited(6), limited(6)], '10 seconds');
            expect(total).toEqual({ isSent: false, tries: 2 });
        })
    );

    it.effect('stops before the next request if the caller withdraws permission during the wait', () =>
        recordTelegram(function* ({ recorder }) {
            const telegram = yield* TelegramService;
            recorder.failures.set('sendMessage', limited(1));
            const send = telegram.call('sendMessage', api => api.sendMessage(1, 'hi'), { guard: Effect.fail('withdrawn') });
            const fiber = yield* Effect.forkChild(Effect.flip(send));
            yield* TestClock.adjust('1 second');
            const failure = yield* Fiber.join(fiber);

            expect(failure).toBe('withdrawn');
            expect(recorder.calls).toHaveLength(1);
        })
    );

    it.effect('never sends again after another refusal or an unknown result', () =>
        Effect.gen(function* () {
            for (const failure of [
                new Error('socket hang up'),
                refusal('sendMessage', 'x', { error_code: 502, parameters: { retry_after: 3 } }),
                refusal('sendMessage', 'x', { error_code: 400, parameters: { retry_after: 3 } })
            ]) {
                const failed = yield* sendAfter([failure, failure], '10 seconds');
                expect(failed).toEqual({ isSent: false, tries: 1 });
            }
        })
    );

    it.effect('never waits for a best-effort call and at most as long as the caller allows', () =>
        Effect.gen(function* () {
            for (const method of ['pinChatMessage', 'answerCallbackQuery', 'sendChatAction', 'setMyCommands']) {
                const bestEffort = yield* sendAfter([limited(1), limited(1)], '10 seconds', { method });
                expect(bestEffort).toEqual({ isSent: false, tries: 1 });
            }

            const overBudget = yield* sendAfter([limited(4)], '10 seconds', { method: 'sendPoll', options: maxWaitInTransaction });
            expect(overBudget).toEqual({ isSent: false, tries: 1 });
            const withinBudget = yield* sendAfter([limited(3)], '10 seconds', { method: 'sendPoll', options: maxWaitInTransaction });
            expect(withinBudget.isSent).toBe(true);
            const exhausted = yield* sendAfter([limited(2), limited(2)], '10 seconds', {
                method: 'sendPoll',
                options: maxWaitInTransaction
            });
            expect(exhausted).toEqual({
                isSent: false,
                tries: 2
            });
        })
    );

    it.effect('starts no attempt with too little time left and ends all attempts together after 10 seconds', () =>
        recordTelegram(function* () {
            const telegram = yield* TelegramService;
            let tries = 0;
            const answer = async (): Promise<boolean> => {
                tries += 1;

                return tries === 1 ? await Promise.reject(limited(6)) : await Promise.withResolvers<boolean>().promise;
            };
            const fiber = yield* Effect.forkChild(Effect.flip(telegram.call('sendMessage', answer)));
            yield* TestClock.adjust('10 seconds');
            const error = yield* Fiber.join(fiber);

            expect(tries).toBe(2);
            expect(error).toMatchObject({ isUncertain: true, retryAfterSeconds: null });
            const tooLate = yield* sendAfter([limited(9)], '10 seconds');
            expect(tooLate).toEqual({ isSent: false, tries: 1 });
        })
    );
});
