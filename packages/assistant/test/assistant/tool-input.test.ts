import { expect, layer } from '@effect/vitest';
import { NoticePreviewService } from '@rondo/core';
import { CoreTestLayer, seedCommunity, seedConfig } from '@rondo/core/testing';
import { DbService, pendingAction } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { askAssistant } from '../@generic/util/ask-assistant.util.ts';
import { toolModel } from '../@generic/util/tool-model.util.ts';

layer(CoreTestLayer, { timeout: 60_000 })('tool input', it => {
    it.effect('refuses invalid ids and dates before executing the tool and accepts a corrected leap day', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('tool-input'));
            const create = { localTime: '19:00', announce: false };
            const model = toolModel(
                { toolName: 'session_roster', input: { sessionId: 'bad' } },
                { toolName: 'player_history', input: { personId: 'bad' } },
                { toolName: 'propose_unlink_alias', input: { aliasId: 'bad' } },
                { toolName: 'propose_update_venue', input: { venueId: 'bad', name: 'Field' } },
                { toolName: 'list_sessions', input: { from: '2026-04-31', to: '2026-05-01' } },
                { toolName: 'propose_create_session', input: { ...create, localDate: '2026-02-29' } },
                { toolName: 'propose_create_session', input: { ...create, localDate: '2028-02-29' } }
            );

            const reply = yield* askAssistant(communityId, model);
            const rows = yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId));

            expect(model.doGenerateCalls).toHaveLength(8);
            const createTool = model.doGenerateCalls[0]?.tools?.find(tool => tool.name === 'propose_create_session');
            expect(createTool).toMatchObject({
                inputSchema: { properties: { localDate: { description: 'ISO date YYYY-MM-DD' } } }
            });
            for (const [index, call] of model.doGenerateCalls.slice(1, 7).entries()) {
                const message = call.prompt.at(-1);
                const result = message?.role === 'tool' ? message.content[0] : null;
                expect(result?.type === 'tool-result' && 'value' in result.output ? result.output.value : '').toContain(
                    index < 4 ? 'UUID' : 'calendar date'
                );
            }
            expect(reply).toMatchObject({ text: 'ok', proposals: [{ actionId: rows[0]?.id }] });
            expect(rows).toMatchObject([{ payload: { localDate: '2028-02-29' } }]);
        })
    );

    it.effect('rejects empty names before a staged action can invalidate the final transaction', () =>
        Effect.gen(function* () {
            const { communityId } = yield* seedCommunity(seedConfig('tools-empty-names'));
            const model = toolModel(
                { toolName: 'propose_create_person', input: { displayName: '' } },
                { toolName: 'propose_create_venue', input: { name: '' } },
                { toolName: 'propose_create_person', input: { displayName: 'Player' } }
            );
            const reply = yield* askAssistant(communityId, model);

            expect(reply.proposals).toHaveLength(1);
            expect(reply.proposals[0]?.summary).toContain('Player');
            for (const call of model.doGenerateCalls.slice(1, 3)) {
                expect(call.prompt.at(-1)).toMatchObject({ role: 'tool', content: [{ output: { type: 'error-text' } }] });
            }
        })
    );

    it.effect('keeps the previous proposal when out-of-range capacities are refused and corrected', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('tools-capacity'));
            const game = { localDate: '2028-02-29', localTime: '19:00', announce: false };
            const model = toolModel(
                { toolName: 'propose_create_person', input: { displayName: 'Player' } },
                { toolName: 'propose_create_session', input: { ...game, capacityMax: 0 } },
                { toolName: 'propose_create_session', input: { ...game, capacityMax: 100 } },
                {
                    toolName: 'propose_update_session',
                    input: { sessionId: '00000000-0000-7000-8000-000000000001', capacityMax: 100, notify: false }
                },
                { toolName: 'propose_create_session', input: { ...game, capacityMax: 99 } }
            );

            const reply = yield* askAssistant(communityId, model);
            const rows = yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId));

            expect(model.doGenerateCalls).toHaveLength(6);
            for (const call of model.doGenerateCalls.slice(2, 5)) {
                expect(call.prompt.at(-1)).toMatchObject({ role: 'tool', content: [{ output: { type: 'error-text' } }] });
            }
            expect(reply.text).toBe('ok');
            expect(reply.proposals).toHaveLength(2);
            expect(rows).toHaveLength(2);
            expect(rows.find(row => row.id === reply.proposals[0]?.actionId)?.kind).toBe('create_person');
            expect(rows.find(row => row.id === reply.proposals[1]?.actionId)?.payload).toMatchObject({
                _tag: 'create_session',
                capacityMax: 99,
                customCapacity: true
            });
        })
    );

    it.effect('checks the prepared action for excess fields before staging it', () =>
        Effect.gen(function* () {
            const previews = yield* NoticePreviewService;
            const { communityId } = yield* seedCommunity(seedConfig('tools-prepared'));
            const model = toolModel({ toolName: 'propose_create_person', input: { displayName: 'Player' } });
            const reply = yield* askAssistant(communityId, model).pipe(
                Effect.provideService(NoticePreviewService, {
                    ...previews,
                    withNotice: (action, context) =>
                        previews.withNotice(action, context).pipe(Effect.map(prepared => ({ ...prepared, extra: true })))
                })
            );

            expect(model.doGenerateCalls[1]?.prompt.at(-1)).toMatchObject({
                role: 'tool',
                content: [{ output: { type: 'json', value: { error: 'unexpected' } } }]
            });
            expect(reply).toEqual({ text: 'ok', proposals: [] });
        })
    );
});
