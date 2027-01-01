import { expect, layer } from '@effect/vitest';
import { AssistantService } from '@rondo/assistant';
import { AssistantTestLayer } from '@rondo/assistant/testing';
import { BoardService, BotLayer, RecordPostService } from '@rondo/bot';
import { DrawRuleEnum, WinRuleEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';
import { ActionFailedError, TeamScheduleService } from '@rondo/core';
import { CoreTestLayer, seedCommunity, seedConfig } from '@rondo/core/testing';
import { webhookSecretHeader } from '@rondo/telegram';
import { recordTelegram } from '@rondo/telegram/testing';
import * as Cause from 'effect/Cause';
import * as ConfigProvider from 'effect/ConfigProvider';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Logger from 'effect/Logger';

import { cronRoute } from '../../src/server/handler/cron-route.handler.ts';
import { gameRoute } from '../../src/server/handler/game-route.handler.ts';
import { telegramRoute } from '../../src/server/handler/telegram-route.handler.ts';

const config = ConfigProvider.fromUnknown({
    CRON_SECRET: 'scheduled',
    TELEGRAM_WEBHOOK_SECRET: 'webhook',
    TELEGRAM_BOT_TOKEN: 'synthetic'
});
const services = Layer.merge(BotLayer, AssistantTestLayer('synthetic')).pipe(
    Layer.provideMerge(CoreTestLayer),
    Layer.merge(ConfigProvider.layer(config))
);

type Deferred = Parameters<Parameters<typeof gameRoute>[1]>[0];

const capture = () => {
    const logged: unknown[] = [];
    const collect = Logger.make(({ message, cause }) => {
        logged.push(message, Cause.pretty(cause));
    });
    const queued: Deferred[] = [];

    return {
        queued,
        schedule: (work: Deferred) => {
            queued.push(work);
        },
        logs: () => JSON.stringify(logged),
        record: Effect.provideService(Logger.CurrentLoggers, new Set([collect]))
    };
};

const boardBody = { initData: 'synthetic', gameId: 'open', mark: null, entries: [] };
const postGame = (body: string) => new Request('https://board.test/api/game', { method: 'POST', body });
const postUpdate = (body: string, headers?: HeadersInit) =>
    new Request('https://board.test/api/telegram', { method: 'POST', headers: headers ?? { [webhookSecretHeader]: 'webhook' }, body });
const cron = (name: string, headers?: HeadersInit) =>
    new Request(`https://board.test/api/cron/${name}`, { headers: headers ?? { authorization: 'Bearer scheduled' } });
const update = (id: number, firstName: string, text: string) => {
    const from = { id, is_bot: false, first_name: firstName };
    const message = { message_id: 1, date: 1_764_500_000, chat: { id, type: 'private' }, from, text };
    return JSON.stringify({ update_id: id + 1, message });
};
const read = (response: Response) => Effect.promise(async () => await response.text());

layer(services, { timeout: 60_000 })('HTTP routes', it => {
    it.effect.each([
        { problem: 'invalid JSON', body: '{', status: 400, code: 'malformed' },
        { problem: 'invalid entries', body: JSON.stringify({ ...boardBody, entries: null }), status: 400, code: 'malformed' },
        { problem: 'invalid launch', body: JSON.stringify(boardBody), status: 401, code: 'open_again' }
    ])('refuses $problem with $status $code', ({ body, status, code }) =>
        recordTelegram(function* () {
            const { schedule, queued } = capture();
            const response = yield* gameRoute(postGame(body), schedule);
            const text = yield* read(response);
            expect(response.status).toBe(status);
            expect(text).toBe(JSON.stringify({ code }));
            expect(queued).toHaveLength(0);
        })
    );

    it.effect('returns an empty 500 for a failed body read without logging the launch', () =>
        recordTelegram(function* () {
            const { schedule, queued, logs, record } = capture();
            const request = postGame(JSON.stringify({ ...boardBody, initData: 'private launch' }));
            yield* Effect.promise(async () => await request.text());
            const response = yield* gameRoute(request, schedule).pipe(record);
            expect(response.status).toBe(500);
            expect(response.body).toBeNull();
            expect(queued).toHaveLength(0);
            expect(logs()).toContain('RequestReadError');
            expect(logs().includes('private launch')).toBe(false);
        })
    );

    it.effect('returns only the refusal code for a game conflict', () =>
        recordTelegram(function* () {
            const board = yield* BoardService;
            const { schedule, queued } = capture();
            const response = yield* gameRoute(postGame(JSON.stringify(boardBody)), schedule).pipe(
                Effect.provideService(BoardService, {
                    ...board,
                    answerBoard: () => Effect.fail(ActionFailedError.make({ failure: { code: 'not_a_player' } }))
                })
            );
            const text = yield* read(response);
            expect(response.status).toBe(409);
            expect(text).toBe('{"code":"not_a_player"}');
            expect(queued).toHaveLength(0);
        })
    );

    it.effect('treats a board answer that cannot be encoded as an empty 500 and logs only codes', () =>
        recordTelegram(function* () {
            const board = yield* BoardService;
            const { schedule, queued, logs, record } = capture();
            const answer = {
                mark: 'private mark',
                board: {
                    title: 'private title',
                    me: testId.person('private person'),
                    isAdmin: false,
                    teams: [],
                    players: [],
                    rules: {
                        minutes: 5.5,
                        goalLimit: null,
                        drawRule: DrawRuleEnum.PLAYERS_DECIDE,
                        winRule: WinRuleEnum.WINNER_STAYS,
                        fieldCount: 1
                    },
                    entries: []
                }
            } as const;
            const response = yield* gameRoute(postGame(JSON.stringify(boardBody)), schedule).pipe(
                Effect.provideService(BoardService, {
                    ...board,
                    answerBoard: () => Effect.succeed({ sessionId: testId.session('session'), answer, isChanged: false })
                }),
                record
            );
            expect(response.status).toBe(500);
            expect(response.body).toBeNull();
            expect(queued).toHaveLength(0);
            expect(logs()).toContain('http_request_failed');
            expect(logs()).toContain('SchemaError');
            expect(logs().includes('private')).toBe(false);
            expect(logs().includes('5.5')).toBe(false);
        })
    );

    it.effect('answers before refreshing a changed board and keeps the answer when the refresh fails', () =>
        recordTelegram(function* () {
            const board = yield* BoardService;
            const posts = yield* RecordPostService;
            const { schedule, queued, logs, record } = capture();
            const answer = { mark: 'same', board: null, internal: 'must not reach the phone' };
            const refreshed: string[] = [];
            const response = yield* gameRoute(postGame(JSON.stringify(boardBody)), schedule).pipe(
                Effect.provideService(RecordPostService, {
                    ...posts,
                    refreshPost: id => Effect.sync(() => refreshed.push(id)).pipe(Effect.andThen(Effect.die(new Error('private text'))))
                }),
                Effect.provideService(BoardService, {
                    ...board,
                    answerBoard: () => Effect.succeed({ sessionId: testId.session('session'), answer, isChanged: true })
                })
            );
            expect(response.status).toBe(200);
            expect(response.headers.get('cache-control')).toBe('no-store');
            expect(refreshed).toHaveLength(0);
            expect(queued).toHaveLength(1);
            yield* Effect.all(queued, { concurrency: 1 }).pipe(record);
            expect(refreshed).toStrictEqual(['session']);
            expect(logs()).toContain('board_refresh_failed');
            expect(logs().includes('private text')).toBe(false);
            expect(response.status).toBe(200);
            const text = yield* read(response);
            expect(text).toBe('{"mark":"same","board":null}');
        })
    );

    it.effect.each([{}, { [webhookSecretHeader]: 'invalid' }])(
        'rejects a missing or wrong webhook header %o before reading the body',
        headers =>
            recordTelegram(function* () {
                const { schedule, queued } = capture();
                const request = postUpdate('{', headers);
                const response = yield* telegramRoute(request, schedule);
                expect(response.status).toBe(401);
                expect(response.body).toBeNull();
                expect(request.bodyUsed).toBe(false);
                expect(queued).toHaveLength(0);
            })
    );

    it.effect('acknowledges unsupported Telegram payloads without retrying them', () =>
        recordTelegram(function* () {
            const { schedule, queued, logs, record } = capture();
            const response = yield* telegramRoute(postUpdate('{'), schedule).pipe(record);
            expect(response.status).toBe(200);
            expect(response.body).toBeNull();
            expect(queued).toHaveLength(0);
            expect(logs()).toContain('update_shape_unsupported');
        })
    );

    it.effect('does not send an assistant reply until after the webhook acknowledgement', () =>
        recordTelegram(function* ({ recorder }) {
            yield* seedCommunity(seedConfig('webhook'));
            const { schedule, queued } = capture();
            const response = yield* telegramRoute(postUpdate(update(42, 'Synthetic', 'Question')), schedule);
            expect(response.status).toBe(200);
            expect(response.body).toBeNull();
            expect(queued).toHaveLength(1);
            expect(recorder.calls).toHaveLength(0);
            yield* Effect.all(queued, { concurrency: 1 }).pipe(
                Effect.provideService(AssistantService, { run: () => Effect.succeed({ text: 'Reply', proposals: [] }) })
            );
            expect(recorder.calls.map(call => call.method)).toStrictEqual(['sendChatAction', 'sendMessage']);
        })
    );

    it.effect('logs only codes when saving a private sender fails and returns an empty 500 for retry', () =>
        recordTelegram(function* () {
            const { schedule, queued, logs, record } = capture();
            // PostgreSQL rejects a zero byte in the name, so the failing query includes the private parameters
            const id = 87_543_219;
            const response = yield* telegramRoute(postUpdate(update(id, 'private sender\u0000', '/start')), schedule).pipe(record);
            const lines = logs();
            expect(response.status).toBe(500);
            expect(response.body).toBeNull();
            expect(queued).toHaveLength(0);
            expect(lines).toContain('http_request_failed');
            expect(lines).toContain('EffectDrizzleQueryError');
            expect(lines.includes('private sender')).toBe(false);
            expect(lines.includes(String(id))).toBe(false);
            expect(lines.includes('Failed query')).toBe(false);
        })
    );

    it.effect.each([
        { name: 'maintenance', expected: { finished: 0, failed: 0 } },
        { name: 'teams', expected: { games: 0, proposed: 0, noticed: 0, failed: 0 } }
    ] as const)('checks the bearer secret and runs the $name job', ({ name, expected }) =>
        recordTelegram(function* () {
            const { schedule, queued } = capture();
            const run = cronRoute(name);
            const missing = yield* run(cron(name, {}), schedule);
            const wrong = yield* run(cron(name, { authorization: 'Bearer incorrect' }), schedule);
            const ok = yield* run(cron(name), schedule);
            const text = yield* read(ok);
            expect(missing.status).toBe(401);
            expect(missing.body).toBeNull();
            expect(wrong.status).toBe(401);
            expect(wrong.body).toBeNull();
            expect(ok.status).toBe(200);
            expect(text).toBe(JSON.stringify(expected));
            expect(queued).toHaveLength(0);
        })
    );

    it.effect('returns an empty 500 without logging details of a failed job', () =>
        recordTelegram(function* () {
            const teams = yield* TeamScheduleService;
            const { schedule, record, logs } = capture();
            const response = yield* cronRoute('teams')(cron('teams'), schedule).pipe(
                Effect.provideService(TeamScheduleService, { ...teams, gamesNearStart: () => Effect.die(new Error('private query')) }),
                record
            );
            expect(response.status).toBe(500);
            expect(response.body).toBeNull();
            expect(logs()).toContain('http_request_failed');
            expect(logs().includes('private query')).toBe(false);
        })
    );
});
