import { expect, layer } from '@effect/vitest';
import { AssistantTestLayer } from '@rondo/assistant/testing';
import { BotLayer, handleUpdate } from '@rondo/bot';
import { CoreTestLayer } from '@rondo/core/testing';
import { recordTelegram } from '@rondo/telegram/testing';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Logger from 'effect/Logger';

import { httpResponse } from '../../src/server/handler/http-response.handler.ts';

const services = Layer.merge(BotLayer, AssistantTestLayer('synthetic')).pipe(Layer.provideMerge(CoreTestLayer));

layer(services, { timeout: 60_000 })('webhook failures', it => {
    it.effect('logs only codes when saving a private sender fails and returns 500 for retry', () =>
        recordTelegram(function* () {
            const logged: unknown[] = [];
            const collect = Logger.make(({ message, cause }) => {
                logged.push(message, Cause.pretty(cause));
            });
            // PostgreSQL rejects a zero byte in the name, so the failing query includes the private parameters
            const from = { id: 87_543_219, is_bot: false, first_name: 'private sender\u0000' };
            const message = { message_id: 1, date: 1_764_500_000, chat: { id: from.id, type: 'private' }, from, text: '/start' };
            const response = yield* handleUpdate({ update_id: 900_070, message }).pipe(
                Effect.as(new Response(null, { status: 200 })),
                httpResponse,
                Effect.provideService(Logger.CurrentLoggers, new Set([collect]))
            );
            const lines = JSON.stringify(logged);

            expect(response.status).toBe(500);
            expect(lines).toContain('EffectDrizzleQueryError');
            expect(lines.includes('private sender')).toBe(false);
            expect(lines.includes(String(from.id))).toBe(false);
            expect(lines.includes('Failed query')).toBe(false);
        })
    );
});
