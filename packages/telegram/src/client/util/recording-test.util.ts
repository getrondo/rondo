import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import { Api } from 'grammy';

import { makeTelegramClient } from '../provider/make-telegram-client.provider.ts';
import { TelegramService } from '../service/telegram.service.ts';

import type { TelegramRecorderInterface } from '../interface/telegram-recorder.interface.ts';

const recordingClient = (recorder: TelegramRecorderInterface) => {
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
};

// Share expensive suite layers, but allocate the recorder and its reply state on every run
export const recordingTest =
    <Fixture extends { readonly recorder: TelegramRecorderInterface }>(makeFixture: () => Fixture) =>
    <Step extends Effect.Effect<unknown, unknown, unknown>, Value>(body: (fixture: Fixture) => Generator<Step, Value, never>) =>
        Effect.suspend(() => {
            const fixture = makeFixture();

            return Effect.gen(() => body(fixture)).pipe(Effect.provideService(TelegramService, recordingClient(fixture.recorder)));
        });
