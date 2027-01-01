import { expect, layer } from '@effect/vitest';
import { VenueService } from '@rondo/core';
import { CoreTestLayer, seedCommunity, seedConfig } from '@rondo/core/testing';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';

import { askAssistant } from '../@generic/util/ask-assistant.util.ts';
import { toolModel } from '../@generic/util/tool-model.util.ts';

layer(CoreTestLayer, { timeout: 60_000 })('tool errors', it => {
    it.effect('reports only a refusal code or unexpected to the model and logs each cause once without its message', () =>
        Effect.gen(function* () {
            const venues = yield* VenueService;
            const { communityId } = yield* seedCommunity(seedConfig('tool-errors'));
            const model = toolModel(
                { toolName: 'session_roster', input: { sessionId: '00000000-0000-7000-8000-000000000001' } },
                { toolName: 'list_venues', input: {} }
            );
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));

            const reply = yield* askAssistant(communityId, model).pipe(
                Effect.provideService(VenueService, { ...venues, list: () => Effect.die(new TypeError('select private_data from venue')) }),
                Effect.provideService(Logger.CurrentLoggers, new Set([logger]))
            );

            expect(reply).toEqual({ text: 'ok', proposals: [] });
            const results = model.doGenerateCalls.slice(1).map(call => call.prompt.at(-1));
            expect(results).toMatchObject([
                { role: 'tool', content: [{ output: { type: 'json', value: { error: 'session_not_found' } } }] },
                { role: 'tool', content: [{ output: { type: 'json', value: { error: 'unexpected' } } }] }
            ]);
            expect(JSON.stringify(results)).not.toContain('private_data');
            expect(JSON.stringify(logs)).not.toContain('private_data');
            expect(logs).toEqual([
                [
                    'assistant_tool_failed',
                    expect.stringContaining('ActionFailedError session_not_found'),
                    { communityId, code: 'session_not_found' }
                ],
                ['assistant_tool_failed', expect.stringContaining('defect TypeError'), { communityId, code: 'unexpected' }]
            ]);
        })
    );

    it.effect('keeps the final answer when the model recovers after sending invalid arguments with an error finish', () =>
        Effect.gen(function* () {
            const { communityId } = yield* seedCommunity(seedConfig('tool-recovery'));
            const model = toolModel({ toolName: 'session_roster', input: { sessionId: 'bad' }, finishReason: 'error' });
            const reply = yield* askAssistant(communityId, model);

            expect(model.doGenerateCalls).toHaveLength(2);
            expect(reply.text).toBe('ok');
        })
    );
});
