import { expect, it } from '@effect/vitest';
import { addGoal, creditGoal, emptyPhone, endMatch, fieldView, recordOf, undoLast } from '@rondo/board';
import { EntryIdSchema } from '@rondo/contracts';
import * as Effect from 'effect/Effect';

import { sampleBoard } from '../../src/landing/util/sample-board.util.ts';

it.effect.each([3, 4, 5])('rotates the sample with %i teams and lets the scorer correct a goal', count =>
    Effect.sync(() => {
        const board = sampleBoard(count);
        let id = 0;
        const tap = {
            now: 0,
            newId: () => {
                id += 1;
                return String(id);
            }
        };
        const goalId = EntryIdSchema.make('sample');
        const scored = addGoal(1, 0, goalId)(emptyPhone, board, tap);
        const credited = creditGoal(scored, tap, { goalId, scorerId: board.me, assistId: null });
        const ended = endMatch(1)(credited, board, tap);
        const reopened = undoLast(ended, tap, 1);
        const corrected = undoLast(reopened, tap, 1);

        expect(new Set(board.players.map(player => player.name)).size).toBe(count * 5);
        expect(board.players.map(player => player.name)).not.toContain('№5');
        expect(fieldView(emptyPhone, board, 1).resting).toHaveLength(count - 2);
        expect(recordOf(board, ended.pending).totals.get(board.me)).toBe(1);
        expect(fieldView(ended, board, 1).teams).toStrictEqual([1, 3]);
        expect(fieldView(reopened, board, 1).score).toStrictEqual([1, 0]);
        expect(fieldView(corrected, board, 1).score).toStrictEqual([0, 0]);
    })
);
