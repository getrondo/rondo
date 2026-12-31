import { expect, it } from '@effect/vitest';
import { causeCodes } from '@rondo/core';
import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as TestClock from 'effect/testing/TestClock';

import { makeGateway } from '../../src/@generic/provider/make-gateway.provider.ts';
import { AiGatewayService, PlaceService } from '../../src/index.ts';

it.effect.each([
    { cause: Object.assign(new Error('private provider details'), { name: 'GatewayAuthenticationError' }), attempts: 1 },
    {
        cause: new APICallError({
            message: 'private rate limit details',
            statusCode: 429,
            responseHeaders: { 'retry-after-ms': '0' },
            url: 'https://example.invalid',
            requestBodyValues: {}
        }),
        attempts: 3
    }
])('keeps only the provider error name in logs after $attempts attempt(s)', ({ cause, attempts }) =>
    Effect.gen(function* () {
        const model = new MockLanguageModelV4({ doGenerate: async () => await Promise.reject(cause) });
        const places = yield* PlaceService.make.pipe(Effect.provideService(AiGatewayService, makeGateway(model)));
        const failure = yield* Effect.flip(places.extract('Field'));

        expect(model.doGenerateCalls).toHaveLength(attempts);
        expect(causeCodes(failure)).toBe(`AssistantUnavailableError ${cause.name}`);
        expect(failure._tag).toBe('AssistantUnavailableError');
        expect(failure._tag === 'AssistantUnavailableError' && failure.cause).toBe(cause);
    })
);

it.effect('aborts a model that never answers a place request after four seconds', () =>
    Effect.gen(function* () {
        const model = new MockLanguageModelV4({ doGenerate: async () => await Promise.withResolvers<never>().promise });
        const places = yield* PlaceService.make.pipe(Effect.provideService(AiGatewayService, makeGateway(model)));
        const fiber = yield* Effect.forkChild(Effect.flip(places.extract('Field')));
        yield* TestClock.adjust('4 seconds');
        const failure = yield* Fiber.join(fiber);

        expect(failure._tag).toBe('TimeoutError');
        expect(model.doGenerateCalls[0]?.abortSignal?.aborted).toBe(true);
    })
);

it.effect.each(['length', 'content-filter'] as const)('keeps a place returned with finish reason %s', unified =>
    Effect.gen(function* () {
        const model = new MockLanguageModelV4({
            doGenerate: {
                content: [{ type: 'text', text: 'Field' }],
                finishReason: { unified, raw: unified },
                usage: {
                    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 1, text: 1, reasoning: 0 }
                },
                warnings: []
            }
        });
        const places = yield* PlaceService.make.pipe(Effect.provideService(AiGatewayService, makeGateway(model)));
        const place = yield* places.extract('Field');

        expect(place).toBe('Field');
    })
);
