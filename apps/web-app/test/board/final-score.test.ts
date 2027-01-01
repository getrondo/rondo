import { expect, it } from '@effect/vitest';
import { emptyPhone, type EntryType } from '@rondo/board';
import { testId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';

import { sampleBoard } from '../../src/landing/util/sample-board.util.ts';

const goalId = testId.entry('00000000-0000-4000-8000-000000000001');
const scorerId = testId.person('00000000-0000-4000-8000-000000000002');
const matchId = testId.match('00000000-0000-4000-8000-000000000003');

const otherScorer = testId.person('00000000-0000-4000-8000-000000000004');
const finish = {
    id: testId.entry('end'),
    by: otherScorer,
    isAdmin: false,
    body: { kind: 'score', matchId, teams: [1, 2], field: 1, goals: [1, 0] }
} as const;

const deliver = (page: Bun.WebView, entries: readonly EntryType[]) =>
    Effect.promise(() =>
        page.evaluate(`(() => {
        const key = 'rondo-board:0:test'
        const phone = JSON.parse(localStorage.getItem(key))
        phone.board.entries.push(...${JSON.stringify(entries)})
        localStorage.setItem(key, JSON.stringify(phone))
        dispatchEvent(new Event('storage'))
    })()`)
    );

const openBoard = (count: number) =>
    Effect.gen(function* () {
        const sample = sampleBoard(count);
        const author = { by: sample.me, isAdmin: false };
        const entries = [
            { ...author, id: goalId, body: { kind: 'goal', matchId, teams: [1, 2], field: 1, side: 0 } },
            { ...author, id: testId.entry('credit'), body: { kind: 'credit', goalId, scorerId, assistId: null } }
        ] as const;
        const board = {
            ...sample,
            players: [
                { personId: scorerId, name: '№7', team: 1 },
                { personId: otherScorer, name: '№8', team: 2 }
            ],
            entries: count === 2 ? entries : []
        };
        // Mount the real board in Chromium with a saved game and no connection to Telegram
        const entry = './board-test.tsx';
        const source = `
            import { flushSync } from 'react-dom'
            import { createRoot } from 'react-dom/client'
            import { GameBoard } from './src/board/screen/game-board.screen.tsx'
            const key = 'rondo-board:0:test'
            if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(${JSON.stringify({ ...emptyPhone, board })}))
            window.fetch = () => Promise.reject(new TypeError('offline'))
            flushSync(() => createRoot(document.body).render(<GameBoard />))
        `;
        const { outputs } = yield* Effect.promise(() =>
            Bun.build({ entrypoints: [entry], files: { [entry]: source }, define: { 'process.env.NODE_ENV': '"production"' } })
        );
        const html = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/board.css">
            <body><script>window.process = { env: {} }
            window.onerror = message => { document.body.innerText = message }</script>
            <script type="module" src="/board.js"></script>`;
        const javascript = outputs.find(file => file.kind === 'entry-point' && file.loader !== 'css');
        const css = outputs.find(file => file.loader === 'css');
        const server = yield* Effect.acquireRelease(
            Effect.sync(() =>
                Bun.serve({
                    hostname: '127.0.0.1',
                    port: 0,
                    routes: {
                        '/': new Response(html, { headers: { 'Content-Type': 'text/html' } }),
                        '/board.js': new Response(javascript, { headers: { 'Content-Type': 'text/javascript' } }),
                        '/board.css': new Response(css, { headers: { 'Content-Type': 'text/css' } })
                    }
                })
            ),
            resource => Effect.promise(() => resource.stop(true))
        );
        const page = yield* Effect.acquireRelease(
            Effect.sync(() => new Bun.WebView({ backend: { type: 'chrome', url: false }, width: 320, height: 812 })),
            view => Effect.sync(() => view.close())
        );
        yield* Effect.promise(() => page.navigate(`${server.url.href}?g=test#tgWebAppData=sample`));
        return page;
    });

it.effect('shows the final score and scorers after a reload and starts a fresh clock in one tap', () =>
    Effect.gen(function* () {
        const page = yield* openBoard(2);
        const initial = yield* Effect.promise(() => page.evaluate('document.body.innerText'));
        expect(initial).toContain('Завершити матч');
        yield* Effect.promise(() => page.click('[data-idle="false"]'));
        const pitch = () =>
            Effect.promise(() =>
                page.evaluate(`({
                    labels: Array.from(document.querySelectorAll('button:has([data-scored])'), e => e.getAttribute('aria-label')),
                    scores: Array.from(document.querySelectorAll('[data-scored]'), e => e.innerText),
                    scorers: Array.from(document.querySelectorAll('[data-scored] + span span'), e => e.innerText),
                    clock: document.querySelector('[data-state]')?.dataset.state,
                    actions: Array.from(document.querySelectorAll('button > span:first-child'), e => e.innerText).filter(Boolean),
                    status: document.querySelector('output:not(header output)').textContent,
                    undo: document.querySelector('[data-idle]').previousElementSibling?.textContent,
                    hint: document.querySelector('main p')?.textContent,
                    sheet: document.querySelector('section[aria-label]')?.getAttribute('aria-label'),
                    matches: Array.from(document.querySelectorAll('li'), e => e.innerText)
                })`)
            );
        const final = {
            labels: [
                'Гол у новому матчі: Червоні, Кінець матчу, Червоні 1, Зелені 0, №7',
                'Гол у новому матчі: Зелені, Кінець матчу, Червоні 1, Зелені 0'
            ],
            scores: ['1', '0'],
            scorers: ['№7'],
            actions: ['Повернути матч', 'Новий матч'],
            status: 'Кінець матчу 1:0',
            hint: 'Гол піде в новий матч',
            undo: 'Повернути матч'
        };
        const finished = yield* pitch();
        expect(finished).toMatchObject(final);
        yield* Effect.promise(() => page.click('button[aria-label^="Гол у новому матчі: Зелені"]'));
        const earlyGoal = yield* pitch();
        expect(earlyGoal).toMatchObject({ scores: ['0', '1'], sheet: 'Новий матч. Хто забив?' });
        yield* Effect.promise(() => page.click('[data-single] button:first-child'));
        const undone = yield* pitch();
        expect(undone).toMatchObject(final);
        yield* Effect.promise(() => page.reload());
        const reloaded = yield* pitch();
        expect(reloaded).toMatchObject(final);

        yield* Effect.promise(() => page.click('[data-idle="false"]'));
        const started = yield* pitch();
        expect(started).toMatchObject({ scores: ['0', '0'], clock: 'running', scorers: [], undo: 'Повернути матч1:0' });

        yield* Effect.promise(() => page.reload());
        yield* Effect.promise(() => page.click('[data-idle="false"]'));
        yield* Effect.promise(() => page.click('button[aria-label^="Гол у новому матчі: Зелені"]'));
        const scored = yield* pitch();
        expect(scored).toMatchObject({ scores: ['0', '1'], matches: ['0:0', '1:0'] });
    }).pipe(Effect.scoped)
);

it.effect('ignores a slow second finish tap without blocking the next kick-off', () =>
    Effect.gen(function* () {
        for (const source of ['local', 'remote']) {
            const page = yield* openBoard(2);
            const tapAt = (ms: number) =>
                Effect.promise(() =>
                    page.evaluate(`(() => { performance.now = () => ${ms}; document.querySelector('[data-idle]').click() })()`)
                );
            if (source === 'local') {
                yield* tapAt(100);
            } else {
                yield* Effect.promise(() => page.evaluate('void (performance.now = () => 100)'));
                yield* deliver(page, [finish]);
            }
            yield* tapAt(1100);
            const guarded = yield* Effect.promise(() => page.evaluate('document.body.innerText'));
            expect(guarded).toContain('Кінець матчу');
            yield* tapAt(1700);
            const state = yield* Effect.promise(() => page.evaluate("document.querySelector('[data-state]')?.dataset.state"));
            expect(state).toBe('running');
        }
    }).pipe(Effect.scoped)
);

it.effect.each(['declined', 'accepted'])('keeps final scorers consistent with a pending and then %s late goal', resolution =>
    Effect.gen(function* () {
        const page = yield* openBoard(2);
        const late = testId.entry('00000000-0000-4000-8000-000000000005');
        const author = { by: scorerId, isAdmin: false };
        yield* deliver(page, [
            finish,
            { ...author, id: late, body: { kind: 'goal', matchId, teams: [1, 2], field: 1, side: 1 } },
            { ...author, id: testId.entry('name'), body: { kind: 'credit', goalId: late, scorerId: otherScorer, assistId: null } }
        ]);
        const scorers = () =>
            Effect.promise(() => page.evaluate("Array.from(document.querySelectorAll('[data-scored] + span'), e => e.innerText)"));
        const pending = yield* scorers();
        expect(pending).toEqual(['№7', '']);
        const body = resolution === 'accepted' ? { ...finish.body, goals: [1, 1] as const } : { kind: 'decline' as const, entryId: late };
        yield* deliver(page, [{ ...finish, id: testId.entry('decision'), body }]);
        const resolved = yield* scorers();
        expect(resolved).toEqual(['№7', resolution === 'accepted' ? '№8' : '']);
    }).pipe(Effect.scoped)
);

it.effect('names the waiting team before the first goal on a three-team board', () =>
    Effect.gen(function* () {
        const page = yield* openBoard(3);
        const text = yield* Effect.promise(() => page.evaluate('document.body.innerText'));
        expect(text).toMatch(/Далі\s*Сині/u);
        yield* Effect.promise(() => page.click('button[aria-label^="Гол: Червоні"]'));
        const running = yield* Effect.promise(() => page.evaluate('document.body.innerText'));
        expect(running).toMatch(/Далі\s*Сині/u);
        const finishLabel = yield* Effect.promise(() => page.evaluate("document.querySelector('[data-idle]').innerText"));
        expect(finishLabel).toBe('Завершити матч');
        yield* Effect.promise(() => page.click('[data-idle="false"]'));
        const previous = yield* Effect.promise(() =>
            page.evaluate("document.querySelectorAll('[data-single] img, [data-single] [role=img]').length")
        );
        expect(previous).toBe(2);
    }).pipe(Effect.scoped)
);
