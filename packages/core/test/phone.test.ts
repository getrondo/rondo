import { describe, expect, it } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';

import {
    addGoal,
    choosePair,
    creditGoal,
    emptyPhone,
    endMatch,
    fieldView,
    receive,
    recordOf,
    spentOf,
    toggleClock,
    undoLast,
    type Tap
} from '../src/board/phone';

import type { BoardView } from '../src/board/board-view.model';
import type { Phone } from '../src/board/phone.model';
import type { DrawRule } from '../src/record/interface/game-rules.interface';

const boardWith = (teams: number, rules: Partial<BoardView['rules']> = {}): BoardView => ({
    title: 'Fri 19:00',
    me: 'p11',
    isAdmin: false,
    teams: Array.from({ length: teams }, (_, index) => ({ ordinal: index + 1, badge: '⚽', name: `Team ${index + 1}` })),
    players: Array.from({ length: teams * 2 }, (_, index) => ({
        personId: `p${Math.floor(index / 2) + 1}${(index % 2) + 1}`,
        name: `P${index}`,
        team: Math.floor(index / 2) + 1
    })),
    rules: { minutes: 7, goalLimit: 2, drawRule: 'players_decide', fieldCount: 1, ...rules },
    entries: []
});

const tapAt = (() => {
    let next = 0;

    return (now = 0): Tap => ({
        now,
        newId: () => {
            next += 1;

            return `id-${next}`;
        }
    });
})();

const goal = (phone: Phone, board: BoardView, side: 0 | 1, field: 1 | 2 = 1) =>
    addGoal(phone, board, tapAt(), { goalId: tapAt().newId(), field, side });
const end = (phone: Phone, board: BoardView, leaves?: number) =>
    endMatch(phone, board, tapAt(), { field: 1, ...(isDefined(leaves) ? { leaves } : {}) });

describe('the live board on one phone', () => {
    it.effect('needs nothing but taps on goals: the winner stays, the next team comes', () =>
        Effect.sync(() => {
            const board = boardWith(3);
            const before = fieldView(emptyPhone, board, 1);
            const scored = goal(goal(emptyPhone, board, 1), board, 1);
            const after = fieldView(scored, board, 1);
            const next = fieldView(end(scored, board), board, 1);

            expect(before).toMatchObject({ teams: [1, 2], score: [0, 0], isBegun: false, resting: [3] });
            expect(after).toMatchObject({ score: [0, 2], isGoalLimit: true, next: { kind: 'pair', teams: [2, 3] } });
            expect(next).toMatchObject({ teams: [2, 3], score: [0, 0], isBegun: false, resting: [1] });
        })
    );

    it.effect.each(['players_decide', 'penalties'] satisfies DrawRule[])('asks who leaves after a draw when the rule is %s', drawRule =>
        Effect.sync(() => {
            const board = boardWith(3, { drawRule });
            const drawn = goal(goal(emptyPhone, board, 0), board, 1);

            expect(fieldView(drawn, board, 1).next).toStrictEqual({ kind: 'ask' });
            expect(fieldView(end(drawn, board, 1), board, 1).teams).toStrictEqual([2, 3]);
        })
    );

    it.effect('takes back a goal, then the end of the match before it, with its clock and its teams', () =>
        Effect.sync(() => {
            const board = boardWith(3);
            const running = toggleClock(goal(choosePair(emptyPhone, 1, [1, 3]), board, 0), board, 1, 1000);
            const ended = end(running, board);
            const wrong = goal(ended, board, 0);
            const once = undoLast(wrong, tapAt(), 1);
            const twice = undoLast(once, tapAt(), 1);

            expect(fieldView(ended, board, 1).teams).toStrictEqual([1, 2]);
            expect(fieldView(once, board, 1)).toMatchObject({ teams: [1, 2], score: [0, 0] });
            expect(fieldView(twice, board, 1)).toMatchObject({ teams: [1, 3], score: [1, 0], clock: { startedAt: 1000 } });
            expect(recordOf(board, twice.pending).matches).toHaveLength(1);
            expect(undoLast(undoLast(twice, tapAt(), 1), tapAt(), 1).done).toHaveLength(0);
        })
    );

    it.effect('keeps a goalless match that ended, and lets a goal name its scorer later', () =>
        Effect.sync(() => {
            const board = boardWith(2);
            const goalless = endMatch(toggleClock(emptyPhone, board, 1, 0), board, tapAt(), { field: 1 });
            const goalId = 'named';
            const phone = addGoal(goalless, board, tapAt(), { goalId, field: 1, side: 0 });
            const credited = creditGoal(phone, tapAt(), { goalId, scorerId: 'p11', assistId: 'p12' });
            const record = recordOf(board, credited.pending);

            expect(record.matches.map(({ score }) => score)).toStrictEqual([
                [0, 0],
                [1, 0]
            ]);
            expect(record.totals.get('p11')).toBe(1);
        })
    );

    it.effect('runs two pitches side by side, and four teams meet everybody once', () =>
        Effect.sync(() => {
            const board = boardWith(4, { fieldCount: 2 });
            const pairs: (readonly number[])[] = [];
            let phone = emptyPhone;

            for (let round = 0; round < 3; round += 1) {
                for (const field of [1, 2] as const) {
                    pairs.push(fieldView(phone, board, field).teams);
                    phone = endMatch(goal(phone, board, 0, field), board, tapAt(), { field });
                }
            }

            const undone = undoLast(goal(phone, board, 1, 2), tapAt(), 1);
            expect(fieldView(undone, board, 2).score).toStrictEqual([0, 1]);
            expect(new Set(pairs.map(pair => pair.join('-')))).toStrictEqual(new Set(['1-2', '3-4', '1-3', '2-4', '1-4', '2-3']));
        })
    );

    it.effect('never proposes a team that still plays on the other pitch', () =>
        Effect.sync(() => {
            const board = boardWith(4, { fieldCount: 2 });
            const ended = end(goal(goal(emptyPhone, board, 0), board, 0, 2), board);
            const both = endMatch(ended, board, tapAt(), { field: 2 });

            expect(fieldView(ended, board, 1)).toMatchObject({ teams: [1, 2], busy: [3, 4] });
            expect(fieldView(both, board, 1).teams).toStrictEqual([1, 3]);

            const rematch = endMatch(toggleClock(ended, board, 1, 0), board, tapAt(), { field: 2 });
            expect(fieldView(rematch, board, 1).teams).toStrictEqual([1, 2]);
            expect(fieldView(rematch, board, 2).busy).toStrictEqual([1, 2]);
        })
    );

    it.effect('counts the clock from its start, so a locked phone loses no time', () =>
        Effect.sync(() => {
            const board = boardWith(2);
            const started = toggleClock(emptyPhone, board, 1, 10_000);
            const paused = toggleClock(started, board, 1, 70_000);
            const again = toggleClock(paused, board, 1, 100_000);

            expect(spentOf(started.fields[0].clock, 430_000)).toBe(420_000);
            expect(spentOf(paused.fields[0].clock, 999_000)).toBe(60_000);
            expect(spentOf(again.fields[0].clock, 110_000)).toBe(70_000);
        })
    );

    it.effect('stops its clock when another phone ends the match', () =>
        Effect.sync(() => {
            const board = boardWith(3);
            const other = end(goal(emptyPhone, board, 0), board);
            const entries = other.pending.map(({ id, body }) => ({ id, body, by: 'p21', isAdmin: false }));
            const running = { ...toggleClock(emptyPhone, board, 1, 1000), board };
            const received = receive(running, [], { mark: 'new', board: { ...board, entries } });

            expect(fieldView(received, received.board ?? board, 1)).toMatchObject({
                teams: [1, 3],
                isBegun: false,
                clock: { startedAt: null }
            });

            const open = { ...goal(running, board, 0), board };
            const missed = [
                { id: 'x', by: 'p21', isAdmin: false, body: { kind: 'score', matchId: 'm0', teams: [1, 2], goals: [1, 1], field: 1 } }
            ] as const;
            expect(receive(open, [], { mark: 'more', board: { ...board, entries: missed } }).fields).toStrictEqual(open.fields);

            const next = toggleClock(received, received.board ?? board, 1, 9000);
            expect(receive(next, [], { mark: 'later', board: { ...board, entries } }).fields).toStrictEqual(next.fields);
        })
    );

    it.effect('keeps taps made while a request was on its way', () =>
        Effect.sync(() => {
            const board = boardWith(2);
            const first = goal(emptyPhone, board, 0);
            const sent = first.pending;
            const second = goal(first, board, 0);
            const received = receive(second, sent, {
                mark: 'new',
                board: { ...board, entries: sent.map(({ id, body }) => ({ id, body, by: board.me, isAdmin: false })) }
            });

            expect(received.pending).toHaveLength(1);
            expect(fieldView(received, received.board ?? board, 1).score).toStrictEqual([2, 0]);
        })
    );
});
