import { afterEach, expect, it } from '@effect/vitest';
import { isDefined, isEmptyArray } from '@rnw-community/shared';
import { addGoal, emptyPhone, endMatch } from '@rondo/board';
import { BoardEndpoint, LocaleEnum, PhoneSchema, type BoardViewSchema, DrawRuleEnum, WinRuleEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';
import * as Context from 'effect/Context';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientError from 'effect/http/HttpClientError';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { boardWords } from '../../src/@generic/util/board-words.util.ts';
import { createBoardStore } from '../../src/board/store/create-board.store.ts';

const own = 'rondo-board:7:open';
const other = 'rondo-board:7:other';
const tap = { id: testId.entry('00000000-0000-4000-8000-000000000001'), happenedAt: 4, body: { kind: 'winner', team: 1 } } as const;
const secondTap = { ...tap, id: testId.entry('00000000-0000-4000-8000-000000000002') };
const unsent = { ...emptyPhone, pending: [tap] };
const unreadable = JSON.stringify({ ...unsent, fields: null });
const otherUnreadable = JSON.stringify({ ...unsent, done: [{ kind: 'future' }] });
const board = {
    title: 'Game',
    me: testId.person('player'),
    isAdmin: false,
    teams: [1, 2].map(ordinal => ({ ordinal, badge: 'red', name: String(ordinal) })),
    players: [],
    rules: { minutes: 5, goalLimit: null, drawRule: DrawRuleEnum.PLAYERS_DECIDE, winRule: WinRuleEnum.WINNER_STAYS, fieldCount: 1 },
    entries: []
} satisfies typeof BoardViewSchema.Type;
const original = Object.getOwnPropertyDescriptor(globalThis, 'window');

afterEach(() => {
    if (isDefined(original)) {
        Object.defineProperty(globalThis, 'window', original);
    } else {
        Reflect.deleteProperty(globalThis, 'window');
    }
});

const fakeStorage = (entries: readonly (readonly [string, string])[]) => {
    const values = new Map(entries);
    const storage = {
        full: false,
        get length() {
            return values.size;
        },
        key: (index: number) => [...values.keys()][index] ?? null,
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => {
            if (storage.full) {
                throw new Error('quota');
            }
            values.set(key, value);
        },
        removeItem: (key: string) => values.delete(key)
    };
    Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: { localStorage: storage, location: { origin: 'https://board.test' } }
    });

    return { storage, values };
};

const open = () => createBoardStore({ gameId: 'open', userId: 7, initData: '', run: () => Promise.resolve() });

// Frozen from the released store. A rollback must leave the backup alone
const releasedForgetOthers = (ownKey: string) => {
    const storage = window.localStorage;
    const keys = Array.from({ length: storage.length }, (_key, index) => storage.key(index) ?? '');
    const decode = Schema.decodeUnknownOption(Schema.fromJsonString(PhoneSchema));
    for (const key of keys.filter(name => name.startsWith('rondo-board:7:') && name !== ownKey)) {
        const phone = decode(storage.getItem(key));
        if (Option.isNone(phone) || isEmptyArray(phone.value.pending)) {
            storage.removeItem(key);
        }
    }
};

it.effect('restores the chosen language and unsent entries without a connection', () =>
    Effect.sync(() => {
        fakeStorage([[own, JSON.stringify({ ...unsent, board: { ...board, locale: LocaleEnum.DE } })]]);
        const { phone } = open().read();
        expect(phone.pending).toEqual([tap]);
        expect(boardWords(phone.board?.locale ?? LocaleEnum.UK)('tapGoal')).toBe('+ Tor');
    })
);

it.effect('rescues pending taps in unreadable games before the first write and before either cleanup runs', () =>
    Effect.sync(() => {
        const { values } = fakeStorage([
            [own, unreadable],
            [other, otherUnreadable],
            ['rondo-board:7:live', JSON.stringify(unsent)],
            ['rondo-board:7:sent', JSON.stringify(emptyPhone)],
            ['rondo-board:8:other', 'private']
        ]);
        const store = open();
        expect(values.has(own)).toBe(false);
        expect(values.has(other)).toBe(false);
        expect(values.has('rondo-board:7:sent')).toBe(false);
        expect(store.read().phone).toStrictEqual(emptyPhone);
        store.change(() => unsent);
        releasedForgetOthers('rondo-board:7:next');
        expect(values.get(own)).toBe(JSON.stringify(unsent));
        expect(values.get('rondo-board:7:live')).toBe(JSON.stringify(unsent));
        expect(values.get('rondo-board:8:other')).toBe('private');
        expect([...values.values()]).toContain(unreadable);
        expect([...values.values()]).toContain(otherUnreadable);
    })
);

it.effect('leaves absent games alone and keeps successive unreadable versions from another window', () =>
    Effect.sync(() => {
        const { values } = fakeStorage([]);
        const store = open();
        expect(values.size).toBe(0);
        values.set(own, '');
        store.reread();
        values.set(own, unreadable);
        store.change(() => unsent);
        releasedForgetOthers(other);
        expect([...values.values()]).toStrictEqual(['', unreadable, JSON.stringify(unsent)]);
    })
);

it.effect('retains the original under quota pressure and saves in-memory taps when space returns', () =>
    Effect.sync(() => {
        const { storage, values } = fakeStorage([
            [own, unreadable],
            [other, 'future']
        ]);
        storage.full = true;
        const store = open();
        store.change(() => unsent);
        expect(store.read()).toMatchObject({ isKept: false, phone: unsent });
        expect(values.get(own)).toBe(unreadable);
        expect(values.get(other)).toBe('future');
        storage.full = false;
        store.change(phone => ({ ...phone, mark: 'saved' }));
        expect(store.read().isKept).toBe(true);
        expect(values.get(own)).toBe(JSON.stringify({ ...unsent, mark: 'saved' }));
        expect([...values.values()]).toContain(unreadable);
    })
);

it.effect('keeps playing in memory when the browser blocks storage access', () =>
    Effect.sync(() => {
        Object.defineProperty(globalThis, 'window', {
            configurable: true,
            value: {
                get localStorage(): Storage {
                    throw new Error('blocked');
                }
            }
        });
        const store = open();
        store.reread();
        store.change(() => unsent);
        expect(store.read()).toMatchObject({ isKept: false, phone: unsent });
    })
);

it.effect('leaves a competing save in place when backing up the open game or cleaning another one', () =>
    Effect.sync(() => {
        const { storage, values } = fakeStorage([[other, otherUnreadable]]);
        const newer = JSON.stringify({ ...emptyPhone, pending: [secondTap] });
        const { setItem } = storage;
        storage.setItem = (key, value) => {
            setItem(key, value);
            if (key.startsWith('rondo-unreadable:')) {
                values.set(key.slice('rondo-unreadable:'.length), newer);
            }
        };
        const store = open();
        expect(values.get(other)).toBe(newer);
        values.set(own, unreadable);
        store.change(() => unsent);
        expect(values.get(own)).toBe(newer);
        expect(store.read()).toMatchObject({ isKept: false, phone: unsent });
        expect([...values.values()]).toContain(unreadable);
        expect([...values.values()]).toContain(otherUnreadable);
    })
);

it.effect('keeps the original and the in-memory taps when every backup slot is occupied', () =>
    Effect.sync(() => {
        const { values } = fakeStorage([[own, unreadable]]);
        const backup = `rondo-unreadable:${own}`;
        for (let index = 0; index < 16; index += 1) {
            values.set(index === 0 ? backup : `${backup}:${index}`, String(index));
        }
        const before = new Map(values);
        const store = open();
        store.change(() => unsent);
        expect(values).toStrictEqual(before);
        expect(store.read()).toMatchObject({ isKept: false, phone: unsent });
    })
);

it.effect('merges taps by id before editing again after a competing write', () =>
    Effect.sync(() => {
        const { values } = fakeStorage([[own, JSON.stringify(unsent)]]);
        const store = open();
        const thirdTap = { ...tap, id: testId.entry('00000000-0000-4000-8000-000000000003') };
        const competing = JSON.stringify({ ...unsent, pending: [tap, secondTap] });
        store.change(phone => {
            values.set(own, competing);
            return { ...phone, pending: [...phone.pending, thirdTap] };
        });
        expect(store.read().isKept).toBe(false);
        expect(values.get(own)).toBe(competing);
        store.change(phone => ({ ...phone, mark: String(phone.pending.length) }));
        expect(store.read().isKept).toBe(true);
        expect(values.get(own)).toBe(JSON.stringify({ ...unsent, mark: '3', pending: [tap, secondTap, thirdTap] }));
    })
);

it.effect.each(['storage', 'memory'])('ends the same match with the goal confirmed in %s after a failed save', newer =>
    Effect.sync(() => {
        const goal = addGoal(1, 0, tap.id)({ ...emptyPhone, board, mark: 'start' }, board, { now: 1, newId: () => secondTap.id });
        const entries = goal.pending.map(({ id, body }) => ({ id, by: board.me, isAdmin: false, body }));
        const confirmed = { ...emptyPhone, board: { ...board, entries }, mark: 'scored' };
        const { storage, values } = fakeStorage([[own, JSON.stringify(goal)]]);
        const store = open();
        storage.full = true;
        store.change(() => (newer === 'memory' ? confirmed : goal));
        storage.full = false;
        values.set(own, JSON.stringify(newer === 'storage' ? confirmed : goal));
        store.change(phone => endMatch(1)(phone, phone.board ?? board, { now: 2, newId: () => '00000000-0000-4000-8000-000000000003' }));

        const persisted = Schema.decodeUnknownOption(Schema.fromJsonString(PhoneSchema))(values.get(own));
        expect(Option.getOrNull(persisted)).toMatchObject({
            board: confirmed.board,
            mark: confirmed.mark,
            pending: [{ body: { kind: 'score', matchId: secondTap.id, goals: [1, 0] } }]
        });
        expect(store.read().phone.pending).toHaveLength(1);
    })
);

it.effect('keeps a refused board hidden when the clear fails and storage becomes writable again', () =>
    Effect.gen(function* () {
        const stale = JSON.stringify({ ...emptyPhone, board: { ...board, locale: LocaleEnum.DE }, mark: 'old' });
        const { storage, values } = fakeStorage([[own, stale]]);
        const client = HttpClient.make(request => {
            const response = Response.json({ code: 'not_a_player' }, { status: 409 });

            return Effect.succeed(HttpClientResponse.fromWeb(request, response));
        });
        const run = Effect.runPromiseWith(Context.make(HttpClient.HttpClient, client));
        let sent = Promise.resolve();
        const store = createBoardStore({
            gameId: 'open',
            userId: 7,
            initData: '',
            run: delivery => {
                sent = run(delivery);

                return sent;
            }
        });
        storage.full = true;
        yield* Effect.promise(store.sync);
        expect(store.read()).toMatchObject({
            locale: LocaleEnum.DE,
            problem: 'not_a_player',
            isKept: false,
            phone: { board: null, mark: null }
        });
        storage.full = false;
        store.change(phone => phone);
        expect(values.get(own)).toBe(JSON.stringify(emptyPhone));
        yield* Effect.promise(() => sent);
        values.set(own, stale);
        store.reread();
        expect(store.read().phone.board).toBeNull();
    })
);

it.effect('posts to the contract endpoint and remembers a delivered batch when saving the answer fails', () =>
    Effect.gen(function* () {
        const { storage, values } = fakeStorage([[own, JSON.stringify(unsent)]]);
        const requests: string[] = [];
        const bodies: (string | undefined)[] = [];
        const client = HttpClient.make((request, url) => {
            bodies.push(request.body._tag === 'Uint8Array' ? request.body.text : '');
            requests.push(`${request.method} ${url.pathname}`);
            const response = requests.length <= 2 ? Response.json({ mark: 'same', board: null }) : new Response(null, { status: 500 });

            return Effect.succeed(HttpClientResponse.fromWeb(request, response));
        });
        const store = createBoardStore({
            gameId: 'open',
            userId: 7,
            initData: '',
            run: Effect.runPromiseWith(Context.make(HttpClient.HttpClient, client))
        });
        storage.full = true;
        yield* Effect.promise(store.sync);
        expect(bodies).toStrictEqual([
            JSON.stringify({ initData: '', gameId: 'open', mark: null, supportsOutcomes: true, entries: [tap] })
        ]);
        expect(requests).toStrictEqual([`${BoardEndpoint.method} ${BoardEndpoint.path}`]);
        expect(store.read()).toMatchObject({ isKept: false, phone: { pending: [] } });
        storage.full = false;
        values.set(own, JSON.stringify({ ...unsent, pending: [tap, secondTap] }));
        yield* Effect.promise(store.sync);
        expect(store.read()).toMatchObject({ isKept: true, phone: { pending: [secondTap] } });
        expect(values.get(own)).toBe(JSON.stringify({ ...emptyPhone, pending: [secondTap] }));
    })
);

it.effect.each([
    { status: 200, body: '{' },
    { status: 200, body: '{"mark":"new"}' },
    { status: 409, body: '{"code":"unknown"}' },
    { status: 200, body: '' },
    { status: 502, body: '<html>Bad gateway</html>' },
    { status: 500, body: '' }
])('keeps unsent taps and reports failed for an unreadable $status answer $body', ({ status, body }) =>
    Effect.gen(function* () {
        const { values } = fakeStorage([[own, JSON.stringify(unsent)]]);
        const client = HttpClient.make(request => Effect.succeed(HttpClientResponse.fromWeb(request, new Response(body, { status }))));
        const store = createBoardStore({
            gameId: 'open',
            userId: 7,
            initData: '',
            run: Effect.runPromiseWith(Context.make(HttpClient.HttpClient, client))
        });

        yield* Effect.promise(store.sync);
        expect(store.read()).toMatchObject({ problem: 'failed', isOffline: false, phone: unsent });
        expect(values.get(own)).toBe(JSON.stringify(unsent));
    })
);

it.effect('saves a tap immediately while delivery is running and keeps it through a network failure', () =>
    Effect.gen(function* () {
        const { values } = fakeStorage([]);
        const release = yield* Deferred.make<boolean>();
        const client = HttpClient.make(request =>
            Deferred.await(release).pipe(
                Effect.andThen(
                    Effect.fail(new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request }) }))
                )
            )
        );
        const store = createBoardStore({
            gameId: 'open',
            userId: 7,
            initData: '',
            run: Effect.runPromiseWith(Context.make(HttpClient.HttpClient, client))
        });
        const sending = store.sync();
        store.change(() => unsent);
        expect(values.get(own)).toBe(JSON.stringify(unsent));
        expect(store.read().isOffline).toBe(false);
        yield* Deferred.succeed(release, true);
        yield* Effect.promise(() => sending);
        expect(store.read()).toMatchObject({ problem: null, isOffline: true, phone: unsent });
    })
);

const interrupted = (status: number) => {
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            controller.enqueue(new TextEncoder().encode(status === 200 ? '{"mark":' : '{"code":'));
        },
        pull(controller) {
            controller.error(new Error('connection lost'));
        }
    });
    return new Response(body, { status });
};

it.effect.each([200, 409])('retries the same taps quietly after a broken %i response stream', status =>
    Effect.gen(function* () {
        const { values } = fakeStorage([[own, JSON.stringify(unsent)]]);
        const bodies: (string | undefined)[] = [];
        const client = HttpClient.make(request => {
            bodies.push(request.body._tag === 'Uint8Array' ? request.body.text : '');
            const response = bodies.length === 1 ? interrupted(status) : Response.json({ mark: 'same', board: null });

            return Effect.succeed(HttpClientResponse.fromWeb(request, response));
        });
        const store = createBoardStore({
            gameId: 'open',
            userId: 7,
            initData: '',
            run: Effect.runPromiseWith(Context.make(HttpClient.HttpClient, client))
        });

        yield* Effect.promise(store.sync);
        expect(store.read()).toMatchObject({ problem: null, isOffline: true, phone: unsent });
        expect(values.get(own)).toBe(JSON.stringify(unsent));
        const batch = JSON.stringify({ initData: '', gameId: 'open', mark: null, supportsOutcomes: true, entries: [tap] });
        expect(bodies).toStrictEqual([batch]);
        yield* Effect.promise(store.sync);
        expect(bodies).toStrictEqual([batch, batch]);
        expect(store.read()).toMatchObject({ problem: null, isOffline: false, phone: { pending: [] } });
    })
);

it.effect('offers retry and keeps the taps if the launch cannot be encoded', () =>
    Effect.gen(function* () {
        const { values } = fakeStorage([[own, JSON.stringify(unsent)]]);
        const client = HttpClient.make(() => Effect.die(new Error('must not send an invalid request')));
        const store = createBoardStore({
            gameId: 'open',
            userId: 7,
            initData: 'x'.repeat(8193),
            run: Effect.runPromiseWith(Context.make(HttpClient.HttpClient, client))
        });

        yield* Effect.promise(store.sync);
        expect(store.read()).toMatchObject({ problem: 'failed', isOffline: false, phone: unsent });
        expect(values.get(own)).toBe(JSON.stringify(unsent));
    })
);
