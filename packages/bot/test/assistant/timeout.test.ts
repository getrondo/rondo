import { expect, layer } from '@effect/vitest';
import { AssistantTestLayer } from '@rondo/assistant/testing';
import { CoreTestLayer, seedCommunity, seedConfig } from '@rondo/core/testing';
import { DbService, assistantMessage, pendingAction } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { eq } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import * as Logger from 'effect/Logger';
import * as TestClock from 'effect/testing/TestClock';

import { DialogService } from '../../src/dialog/service/dialog.service.ts';
import { conversation } from '../support/conversation.ts';
import { grantOrganizer } from '../support/season.ts';

const fallback = 'Не зрозумів текст, нічого не надіслано. Напиши, наприклад: пн 19:30 18, або збери кнопками.';

layer(DialogService.layer.pipe(Layer.provideMerge(CoreTestLayer)), { timeout: 60_000 })('assistant replies', it => {
    it.effect('shows the same private fallback when the assistant never replies', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* seedCommunity(seedConfig('assistant-timeout'));
            const owner = { id: 8855, first_name: 'Admin', is_bot: false, language_code: 'uk' } as const;
            yield* grantOrganizer(communityId, owner.id);
            const admin = conversation(recorder, owner);
            const started = yield* Deferred.make<boolean>();
            const stalled = new MockLanguageModelV4({
                doGenerate: async () => {
                    Deferred.doneUnsafe(started, Effect.succeed(true));
                    return await Promise.withResolvers<never>().promise;
                }
            });
            const services = yield* Layer.build(AssistantTestLayer(stalled));
            const fiber = yield* admin.type('hello').pipe(Effect.provide(services), Effect.forkChild);
            yield* Deferred.await(started);
            yield* TestClock.adjust('45 seconds');
            yield* Fiber.join(fiber);

            expect(stalled.doGenerateCalls[0]?.abortSignal?.aborted).toBe(true);
            expect(admin.screen().text).toBe(fallback);
        })
    );

    it.effect.each([
        { unified: 'error', id: 8856 },
        { unified: 'interrupted', id: 8857 }
    ] as const)('discards a successful proposal and sends the fallback after a model step ends with $unified', ({ unified, id }) =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig(`assistant-${unified}`));
            yield* grantOrganizer(communityId, id);
            const admin = conversation(recorder, { id, first_name: 'Admin', is_bot: false, language_code: 'uk' });
            const usage = {
                inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 1, text: 1, reasoning: 0 }
            };
            const model = new MockLanguageModelV4({
                doGenerate: [
                    {
                        content: [
                            {
                                type: 'tool-call',
                                toolCallId: 'call-1',
                                toolName: 'propose_create_person',
                                input: JSON.stringify({ displayName: 'Player' })
                            }
                        ],
                        finishReason: { unified: 'tool-calls', raw: 'tool_use' },
                        usage,
                        warnings: []
                    },
                    {
                        content: [{ type: 'text', text: 'partial reply' }],
                        finishReason: { unified, raw: 'private detail' },
                        usage,
                        warnings: []
                    }
                ]
            });
            const services = yield* Layer.build(AssistantTestLayer(model));
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            yield* admin.type('hello').pipe(Effect.provide(services), Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            const rows = yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId));
            const messages = yield* db
                .select()
                .from(assistantMessage)
                .where(eq(assistantMessage.tgUserId, BigInt(id)));

            expect(model.doGenerateCalls[1]?.prompt.at(-1)).toMatchObject({
                role: 'tool',
                content: [{ output: { value: { status: 'awaiting_admin_confirmation' } } }]
            });
            expect(logs).toEqual([['assistant_run_failed', 'AssistantUnavailableError', { communityId }]]);
            expect(rows).toEqual([]);
            expect(messages).toEqual([]);
            expect(admin.screen().text).toBe(fallback);
        })
    );
});
