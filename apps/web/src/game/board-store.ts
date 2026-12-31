import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { BoardAnswerSchema, mostEntriesAtOnce } from '@rondo/core/board/board-view.model';
import { emptyPhone, receive } from '@rondo/core/board/phone';
import { PhoneSchema, type Phone } from '@rondo/core/board/phone.model';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { postBoard } from './post-board';
import { quietly } from './utils/quietly.util';

import type * as HttpClient from 'effect/http/HttpClient';

const waitMs = 15_000;
const prefix = 'rondo-board:';

const decodePhone = Schema.decodeUnknownOption(Schema.fromJsonString(PhoneSchema));
const decodeAnswer = Schema.decodeUnknownEffect(Schema.fromJsonString(BoardAnswerSchema));
const decodeRefusal = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Struct({ code: Schema.String })));

class RefusedError extends Schema.TaggedError<RefusedError, { readonly brand: unique symbol }>()('RefusedError', { code: Schema.String }) {}

const isRefused = Schema.is(RefusedError);

export interface BoardState {
    readonly phone: Phone;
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

// Other evenings go once everything of them has been delivered
const forgetOthers = (own: string, user: string) => {
    const storage = window.localStorage;
    const keys = Array.from({ length: storage.length }, (_key, index) => storage.key(index) ?? '');

    for (const key of keys.filter(name => name.startsWith(user) && name !== own)) {
        const phone = decodePhone(storage.getItem(key));

        if (Option.isNone(phone) || !isNotEmptyArray(phone.value.pending)) {
            storage.removeItem(key);
        }
    }
};

export const createBoardStore = ({ gameId, userId, initData, run }: StoreInput) => {
    const user = `${prefix}${userId}:`;
    const key = `${user}${gameId}`;
    const listeners = new Set<() => void>();
    const written = () => quietly(() => window.localStorage.getItem(key)).pipe(Option.flatMap(decodePhone));
    let state: BoardState = {
        phone: Option.getOrElse(written(), () => emptyPhone),
        problem: null,
        isOffline: false,
        isKept: true
    };
    let isSending = false;
    const show = (next: Partial<BoardState>) => {
        state = { ...state, ...next };

        for (const listener of listeners) {
            listener();
        }
    };
    // Another window of the same board may have written taps since. Without a storage only this window knows its own
    const keep = (step: (phone: Phone) => Phone) => {
        const phone = step(state.isKept ? Option.getOrElse(written(), () => state.phone) : state.phone);
        // A full or blocked storage must not stop the game: the taps stay in memory and are still sent
        const saved = quietly(() => window.localStorage.setItem(key, JSON.stringify(phone)));
        show({ phone, isKept: Option.isSome(saved) });
    };

    const exchange = Effect.gen(function* () {
        const sent = state.phone.pending.slice(0, mostEntriesAtOnce);
        const body = JSON.stringify({ initData, gameId, mark: state.phone.mark, entries: sent });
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
        show({ problem: null, isOffline: false });

        return null;
    }).pipe(
        Effect.timeout(waitMs),
        Effect.tapError(error =>
            Effect.sync(() => {
                show(isRefused(error) ? { problem: error.code, isOffline: false } : { isOffline: true });

                // Whoever may not record any more does not see the players either, also not without a network
                if (isRefused(error) && error.code === 'not_a_player') {
                    keep(phone => ({ ...phone, board: null, mark: null }));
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
            if (state.isKept) {
                Option.map(written(), phone => show({ phone }));
            }
        },
        change: (step: (phone: Phone) => Phone) => {
            keep(step);
            void sync();
        },
        sync
    };
};

export type BoardStore = ReturnType<typeof createBoardStore>;
