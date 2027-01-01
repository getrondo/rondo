import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { emptyPhone, mergePhone, receive } from '@rondo/board';
import { type EntryIdType, type LocaleEnum, PhoneSchema, mostEntriesAtOnce, type BoardAnswerSchema } from '@rondo/contracts';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { quietly } from '../../@generic/util/quietly.util.ts';
import { postBoard } from '../provider/post-board.provider.ts';

import type * as HttpClient from 'effect/http/HttpClient';

const waitMs = 15_000;
const prefix = 'rondo-board:';
const backupSlots = 16;

const decodePhone = Schema.decodeUnknownOption(Schema.fromJsonString(PhoneSchema));

interface BoardState {
    readonly locale: LocaleEnum | null;
    readonly phone: typeof PhoneSchema.Type;
    // Why the server said no. A missing network is not a problem, only a delay
    readonly problem: string | null;
    readonly isOffline: boolean;
    // The phone has written the taps down, so closing the board loses nothing
    readonly isKept: boolean;
}

interface StoreInput {
    readonly gameId: string;
    readonly userId: number;
    readonly initData: string;
    readonly run: (delivery: Effect.Effect<void, never, HttpClient.HttpClient>) => Promise<void>;
}

// A missing phone can be replaced. None means storage failed or changed while we read it
const readStored = (key: string) =>
    quietly(() => {
        const storage = window.localStorage;
        const raw = storage.getItem(key);

        if (!isDefined(raw)) {
            return { raw, phone: null };
        }

        const phone = decodePhone(raw);

        if (Option.isSome(phone)) {
            return { raw, phone: phone.value };
        }

        // Older versions delete unreadable values under the board prefix. Keep every distinct version outside it
        const backup = `rondo-unreadable:${key}`;
        for (let index = 0; index < backupSlots; index += 1) {
            const name = index === 0 ? backup : `${backup}:${index}`;
            const kept = storage.getItem(name);

            if (isDefined(kept) && kept !== raw) {
                continue;
            }
            if (!isDefined(kept)) {
                storage.setItem(name, raw);
            }
            if (storage.getItem(key) !== raw) {
                return null;
            }
            storage.removeItem(key);

            return { raw: null, phone: null };
        }

        return null;
    }).pipe(Option.flatMap(Option.fromNullishOr));

// Other evenings go once everything of them has been delivered
const forgetOthers = (own: string, user: string) => {
    const storage = window.localStorage;
    const keys = Array.from({ length: storage.length }, (_key, index) => storage.key(index) ?? '');

    for (const key of keys.filter(name => name.startsWith(user) && name !== own)) {
        const stored = readStored(key);

        if (Option.isNone(stored)) {
            continue;
        }
        const { raw, phone } = stored.value;

        if (isDefined(phone) && !isNotEmptyArray(phone.pending) && storage.getItem(key) === raw) {
            storage.removeItem(key);
        }
    }
};

const savePhone = (key: string, raw: string | null, phone: typeof PhoneSchema.Type) =>
    Option.contains(
        quietly(() => {
            const value = JSON.stringify(phone);
            const storage = window.localStorage;
            if (storage.getItem(key) !== raw) {
                return false;
            }
            storage.setItem(key, value);
            return true;
        }),
        true
    );

const createPhone = (gameId: string, userId: number) => {
    const user = `${prefix}${userId}:`;
    const key = `${user}${gameId}`;
    const listeners = new Set<() => void>();
    const written = () => readStored(key).pipe(Option.flatMap(({ phone }) => Option.fromNullishOr(phone)));
    const acknowledged = new Set<EntryIdType>();
    const initial = Option.getOrElse(written(), () => emptyPhone);
    let state: BoardState = {
        locale: initial.board?.locale ?? null,
        phone: initial,
        problem: null,
        isOffline: false,
        isKept: true
    };

    let isDenied = false;
    const show = (next: Partial<BoardState>) => {
        state = { ...state, ...next, locale: next.phone?.board?.locale ?? state.locale };

        for (const listener of listeners) {
            listener();
        }
    };
    // Another window of the same board may have written taps since. Without a storage only this window knows its own
    const keep = (step: (phone: typeof PhoneSchema.Type) => typeof PhoneSchema.Type) => {
        const stored = readStored(key);
        const other = Option.getOrNull(stored)?.phone;
        let current = state.phone;

        if (isDefined(other)) {
            current = state.isKept ? other : mergePhone(current, other, acknowledged);
        }

        const phone = step(isDenied ? { ...current, board: null, mark: null } : current);
        const isKept = Option.isSome(stored) && savePhone(key, stored.value.raw, phone);
        if (isKept) {
            acknowledged.clear();
        }
        show({ phone, isKept });
    };

    quietly(() => forgetOthers(key, user));

    return {
        subscribe: (listener: () => void) => {
            listeners.add(listener);

            return () => {
                listeners.delete(listener);
            };
        },
        read: () => state,
        // Another window of the same board wrote something. Taps this one could not write are only here
        reread: () => {
            if (state.isKept && !isDenied) {
                Option.map(written(), phone => show({ phone }));
            }
        },
        keep,
        accept: (sent: BoardState['phone']['pending'], answer: typeof BoardAnswerSchema.Type) => {
            keep(phone => receive(phone, sent, answer));
            isDenied = false;
            // A failed save can leave the delivered batch in storage even when the answer had no board
            if (!state.isKept) {
                for (const { id } of sent) {
                    acknowledged.add(id);
                }
            }
            show({ problem: null, isOffline: false });
        },
        fail: (problem: string | null) => {
            show(isDefined(problem) ? { problem, isOffline: false } : { isOffline: true });
            // A revoked recorder must not see the players, even without a network
            if (problem === 'not_a_player') {
                isDenied = true;
                keep(phone => phone);
            }
        }
    };
};

export const createBoardStore = ({ gameId, userId, initData, run }: StoreInput) => {
    const { read, subscribe, reread, keep, accept, fail } = createPhone(gameId, userId);
    let isSending = false;
    const exchange = Effect.gen(function* () {
        const { pending, mark } = read().phone;
        const sent = pending.slice(0, mostEntriesAtOnce);
        const answer = yield* postBoard({ initData, gameId, mark, entries: sent });
        accept(sent, answer);
    }).pipe(
        Effect.timeout(waitMs),
        Effect.catchTags({
            RefusedError: ({ code }) => Effect.sync(() => fail(code)),
            HttpClientError: () => Effect.sync(() => fail(null)),
            TimeoutError: () => Effect.sync(() => fail(null))
        }),
        Effect.ensuring(
            Effect.sync(() => {
                isSending = false;
            })
        )
    );

    const sync = async () => {
        if (isSending) {
            return;
        }

        isSending = true;
        await run(exchange);

        // Taps made meanwhile go at once, but only while the network lets something through
        const { phone, isOffline, problem } = read();
        if (isNotEmptyArray(phone.pending) && !isOffline && !isDefined(problem)) {
            await sync();
        }
    };

    return {
        read,
        subscribe,
        reread,
        change: (step: (phone: typeof PhoneSchema.Type) => typeof PhoneSchema.Type) => {
            keep(step);
            void sync();
        },
        sync
    };
};
