import { expect, it } from '@effect/vitest';
import { testId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';

import { addGoal, emptyPhone, endMatch, lastDone, receive, toggleClock, undoLast } from '../../src/index.ts';
import { boardWith } from '../@generic/util/board-with.util.ts';

import type { BoardViewSchema, PhoneSchema } from '@rondo/contracts';

type Phone = typeof PhoneSchema.Type;
type Board = typeof BoardViewSchema.Type;

const tap = { now: 1, newId: () => crypto.randomUUID() };
const next = { ...tap, now: 2 };
const upload = (phone: Phone, board: Board) => [
    ...board.entries,
    ...phone.pending.map(entry => ({ ...entry, by: board.me, isAdmin: false }))
];

it.effect.each([2, 3, 5])('does not undo a goal after another phone finished the match with %i teams', count =>
    Effect.sync(() => {
        const board = boardWith(count, { fieldCount: count === 5 ? 2 : 1 });
        const scored = addGoal(1, 0, testId.entry('red'))(emptyPhone, board, tap);
        const other = { ...board, me: testId.person('p21'), entries: upload(scored, board) };
        const finished = endMatch(1)(emptyPhone, other, next);
        const saved = { ...board, entries: upload(finished, other) };
        const synced = receive(scored, scored.pending, { board: saved, mark: 'finished' });
        const restarted = toggleClock(1)(synced, saved, next);

        expect(lastDone(synced, 1)).toBeNull();
        expect(lastDone(restarted, 1)).toBeNull();
        expect(undoLast(restarted, next, 1)).toBe(restarted);
    })
);

it.effect.each([2, 3, 5])('can reopen a draw only until another phone records the next match with %i teams', count =>
    Effect.sync(() => {
        const board = boardWith(count, { fieldCount: count === 5 ? 2 : 1 });
        const finished = endMatch(1)(emptyPhone, board, tap);
        const timed = toggleClock(1)(finished, board, next);
        expect(lastDone(timed, 1)?.kind).toBe('end');
        expect(undoLast(timed, next, 1).pending.at(-1)?.body.kind).toBe('reopen');

        const other = { ...board, me: testId.person('p21'), entries: upload(finished, board) };
        const scored = addGoal(1, 1, testId.entry('blue'))(emptyPhone, other, next);
        const ended = endMatch(1)(scored, other, next);
        for (const phone of [scored, ended]) {
            const saved = { ...board, entries: upload(phone, other) };
            const synced = receive(finished, finished.pending, { board: saved, mark: 'next' });
            expect(lastDone(synced, 1)).toBeNull();
            expect(undoLast(synced, tap, 1)).toBe(synced);
        }
    })
);

it.effect('can reopen the last match on one pitch when another phone scores on a separate pitch', () =>
    Effect.sync(() => {
        const board = boardWith(4, { fieldCount: 2 });
        const finished = endMatch(1)(emptyPhone, board, tap);
        const other = { ...board, me: testId.person('p21'), entries: upload(finished, board) };
        const scored = addGoal(2, 0, testId.entry('other'))(emptyPhone, other, next);
        const saved = { ...board, entries: upload(scored, other) };
        const synced = receive(finished, finished.pending, { board: saved, mark: 'parallel' });
        expect(lastDone(synced, 1)?.kind).toBe('end');
        expect(undoLast(synced, next, 1).pending.at(-1)?.body.kind).toBe('reopen');
    })
);
