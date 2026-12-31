import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { BoardAnswerSchema, BoardRefusalSchema, PhoneSchema, mostEntriesAtOnce, type BoardRequestSchema } from '@rondo/contracts';
import { emptyPhone, mergePhone, receive } from '@rondo/core/board/phone';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { postBoard } from './post-board';
import { quietly } from './utils/quietly.util';

import type * as HttpClient from 'effect/http/HttpClient';

const waitMs = 15_000;
const prefix = 'rondo-board:';
const backupSlots = 16;

const decodePhone = Schema.decodeUnknownOption(Schema.fromJsonString(PhoneSchema));
const decodeAnswer = Schema.decodeUnknownEffect(Schema.fromJsonString(BoardAnswerSchema));
const decodeRefusal = Schema.decodeUnknownOption(Schema.fromJsonString(BoardRefusalSchema));

class RefusedError extends Schema.TaggedError<RefusedError, { readonly brand: unique symbol }>()('RefusedError', { code: Schema.String }) {}

const isRefused = Schema.is(RefusedError);

export interface BoardState {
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

export const createBoardStore = ({ gameId, userId, initData, run }: StoreInput) => {
    const user = `${prefix}${userId}:`;
    const key = `${user}${gameId}`;
    const listeners = new Set<() => void>();
    const written = () => readStored(key).pipe(Option.flatMap(({ phone }) => Option.fromNullishOr(phone)));
    const acknowledged = new Set<string>();
    let state: BoardState = {
        phone: Option.getOrElse(written(), () => emptyPhone),
        problem: null,
        isOffline: false,
        isKept: true
    };
    let isSending = false;
    let isDenied = false;
    const show = (next: Partial<BoardState>) => {
        state = { ...state, ...next };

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
        const saved = stored.pipe(
            Option.flatMap(({ raw }) =>
                quietly(() => {
                    const value = JSON.stringify(phone);
                    const storage = window.localStorage;
                    if (storage.getItem(key) !== raw) {
                        return false;
                    }
                    storage.setItem(key, value);

                    return true;
                })
            )
        );
        const isKept = Option.contains(saved, true);
        if (isKept) {
            acknowledged.clear();
        }
        show({ phone, isKept });
    };

    const exchange = Effect.gen(function* () {
        const sent = state.phone.pending.slice(0, mostEntriesAtOnce);
        const body = JSON.stringify({ initData, gameId, mark: state.phone.mark, entries: sent } satisfies typeof BoardRequestSchema.Type);
        const { status, text } = yield* postBoard(body);

        if (status !== 200) {
            const code = decodeRefusal(text).pipe(
                Option.map(refusal => refusal.code),
                Option.getOrElse(() => 'failed')
            );

            return yield* RefusedError.make({ code });
        }

        // An answer that cannot be read is not a missing network, for example from a newer version
        const answer = yield* decodeAnswer(text).pipe(Effect.mapError(() => RefusedError.make({ code: 'failed' })));
        keep(phone => receive(phone, sent, answer));
        isDenied = false;
        // A failed save can leave the delivered batch in storage even when the answer had no board
        if (!state.isKept) {
            for (const { id } of sent) {
                acknowledged.add(id);
            }
        }
        show({ problem: null, isOffline: false });

        return null;
    }).pipe(
        Effect.timeout(waitMs),
        Effect.tapError(error =>
            Effect.sync(() => {
                show(isRefused(error) ? { problem: error.code, isOffline: false } : { isOffline: true });

                // Whoever may not record any more does not see the players either, also not without a network
                if (isRefused(error) && error.code === 'not_a_player') {
                    isDenied = true;
                    keep(phone => phone);
                }
            })
        ),
        Effect.ignore,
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
        if (isNotEmptyArray(state.phone.pending) && !state.isOffline && !isDefined(state.problem)) {
            await sync();
        }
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
        change: (step: (phone: typeof PhoneSchema.Type) => typeof PhoneSchema.Type) => {
            keep(step);
            void sync();
        },
        sync
    };
};

export type BoardStore = ReturnType<typeof createBoardStore>;
