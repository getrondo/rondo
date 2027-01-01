import { describe, expect, it } from '@effect/vitest';
import { type BoardViewSchema, type PhoneSchema, DrawRuleEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';

import {
    addGoal,
    choosePair,
    creditGoal,
    emptyPhone,
    endMatch,
    fieldView,
    mergePhone,
    receive,
    recordOf,
    spentOf,
    toggleClock,
    undoLast
} from '../../src/index.ts';

import type { TapInterface } from '../../src/phone/interface/tap.interface.ts';

const boardWith = (teams: number, rules: Partial<(typeof BoardViewSchema.Type)['rules']> = {}): typeof BoardViewSchema.Type => ({
    title: 'Fri 19:00',
    me: testId.person('p11'),
    isAdmin: false,
    teams: Array.from({ length: teams }, (_, index) => ({ ordinal: index + 1, badge: '⚽', name: `Team ${index + 1}` })),
    players: Array.from({ length: teams * 2 }, (_, index) => ({
        personId: testId.person(`p${Math.floor(index / 2) + 1}${(index % 2) + 1}`),
        name: `P${index}`,
        team: Math.floor(index / 2) + 1
    })),
    rules: { minutes: 7, goalLimit: 2, drawRule: DrawRuleEnum.PLAYERS_DECIDE, fieldCount: 1, ...rules },
    entries: []
});

const tapAt = (() => {
    let next = 0;

    return (now = 0): TapInterface => ({
        now,
        newId: () => {
            next += 1;

            return `id-${next}`;
        }
    });
})();

const goal = (phone: typeof PhoneSchema.Type, board: typeof BoardViewSchema.Type, side: 0 | 1) =>
    addGoal(1, side, testId.entry(tapAt().newId()))(phone, board, tapAt());
const end = (phone: typeof PhoneSchema.Type, board: typeof BoardViewSchema.Type, leaves?: number) =>
    endMatch(1, leaves)(phone, board, tapAt());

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

    it.effect.each([DrawRuleEnum.PLAYERS_DECIDE, DrawRuleEnum.PENALTIES] satisfies DrawRuleEnum[])(
        'asks who leaves after a draw when the rule is %s',
        drawRule =>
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
            const running = toggleClock(1)(goal(choosePair(emptyPhone, 1, [1, 3]), board, 0), board, tapAt(1000));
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
            const goalless = endMatch(1)(toggleClock(1)(emptyPhone, board, tapAt(0)), board, tapAt());
            const goalId = testId.entry('named');
            const phone = addGoal(1, 0, goalId)(goalless, board, tapAt());
            const credited = creditGoal(phone, tapAt(), { goalId, scorerId: testId.person('p11'), assistId: testId.person('p12') });
            const record = recordOf(board, credited.pending);

            expect(record.matches.map(({ score }) => score)).toStrictEqual([
                [0, 0],
                [1, 0]
            ]);
            expect(record.totals.get(testId.person('p11'))).toBe(1);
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
                    phone = endMatch(field)(addGoal(field, 0, testId.entry(tapAt().newId()))(phone, board, tapAt()), board, tapAt());
                }
            }

            const undone = undoLast(addGoal(2, 1, testId.entry(tapAt().newId()))(phone, board, tapAt()), tapAt(), 1);
            expect(fieldView(undone, board, 2).score).toStrictEqual([0, 1]);
            expect(new Set(pairs.map(pair => pair.join('-')))).toStrictEqual(new Set(['1-2', '3-4', '1-3', '2-4', '1-4', '2-3']));
        })
    );

    it.effect('never proposes a team that still plays on the other pitch', () =>
        Effect.sync(() => {
            const board = boardWith(4, { fieldCount: 2 });
            const ended = end(addGoal(2, 0, testId.entry(tapAt().newId()))(goal(emptyPhone, board, 0), board, tapAt()), board);
            const both = endMatch(2)(ended, board, tapAt());

            expect(fieldView(ended, board, 1)).toMatchObject({ teams: [1, 2], busy: [3, 4] });
            expect(fieldView(both, board, 1).teams).toStrictEqual([1, 3]);

            const rematch = endMatch(2)(toggleClock(1)(ended, board, tapAt(0)), board, tapAt());
            expect(fieldView(rematch, board, 1).teams).toStrictEqual([1, 2]);
            expect(fieldView(rematch, board, 2).busy).toStrictEqual([1, 2]);
        })
    );

    it.effect('counts the clock from its start, so a locked phone loses no time', () =>
        Effect.sync(() => {
            const board = boardWith(2);
            const started = toggleClock(1)(emptyPhone, board, tapAt(10_000));
            const paused = toggleClock(1)(started, board, tapAt(70_000));
            const again = toggleClock(1)(paused, board, tapAt(100_000));

            expect(spentOf(started.fields[0].clock, 430_000)).toBe(420_000);
            expect(spentOf(paused.fields[0].clock, 999_000)).toBe(60_000);
            expect(spentOf(again.fields[0].clock, 110_000)).toBe(70_000);
        })
    );

    it.effect('stops its clock when another phone ends the match', () =>
        Effect.sync(() => {
            const board = boardWith(3);
            const other = end(goal(emptyPhone, board, 0), board);
            const entries = other.pending.map(({ id, body }) => ({ id, body, by: testId.person('p21'), isAdmin: false }));
            const running = { ...toggleClock(1)(emptyPhone, board, tapAt(1000)), board };
            const received = receive(running, [], { mark: 'new', board: { ...board, entries } });

            expect(fieldView(received, received.board ?? board, 1)).toMatchObject({
                teams: [1, 3],
                isBegun: false,
                clock: { startedAt: null }
            });

            const open = { ...goal(running, board, 0), board };
            const missed = [
                {
                    id: testId.entry('x'),
                    by: testId.person('p21'),
                    isAdmin: false,
                    body: { kind: 'score', matchId: testId.match('m0'), teams: [1, 2], goals: [1, 1], field: 1 }
                }
            ] as const;
            expect(receive(open, [], { mark: 'more', board: { ...board, entries: missed } }).fields).toStrictEqual(open.fields);

            const next = toggleClock(1)(received, received.board ?? board, tapAt(9000));
            expect(receive(next, [], { mark: 'later', board: { ...board, entries } }).fields).toStrictEqual(next.fields);
        })
    );

    it.effect('orders offline goals before a later undo from storage and keeps simultaneous taps in order', () =>
        Effect.sync(() => {
            const board = boardWith(2);
            const first = addGoal(1, 0, testId.entry('first'))({ ...emptyPhone, board, mark: 'here' }, board, tapAt(10));
            const both = addGoal(1, 1, testId.entry('second'))(first, board, tapAt(10));
            const undone = undoLast(both, tapAt(20), 1);
            const stored = { ...emptyPhone, board: { ...board, title: 'Other' }, mark: 'there', pending: undone.pending.slice(2) };
            const merged = mergePhone(both, stored, new Set());

            expect(merged.pending).toStrictEqual(undone.pending);
            expect(merged.board).toBe(board);
            expect(merged.mark).toBe('here');
            expect(fieldView(merged, board, 1).score).toStrictEqual([1, 0]);
        })
    );

    it.effect('stops its clock when the board in storage already has the end of the match', () =>
        Effect.sync(() => {
            const board = boardWith(3);
            const running = { ...toggleClock(1)(emptyPhone, board, tapAt(1000)), board, mark: 'here' };
            const entries = end(goal(emptyPhone, board, 0), board).pending.map(({ id, body }) => ({
                id,
                body,
                by: board.me,
                isAdmin: false
            }));
            const stored = { ...emptyPhone, board: { ...board, entries }, mark: 'ended' };
            const merged = mergePhone(running, stored, new Set());

            expect(merged.mark).toBe('ended');
            expect(fieldView(merged, stored.board, 1)).toMatchObject({ teams: [1, 3], clock: { startedAt: null }, isBegun: false });
        })
    );

    it.effect('keeps a board found in storage through a late response with fewer entries', () =>
        Effect.sync(() => {
            const board = boardWith(2);
            const scored = goal(emptyPhone, board, 1);
            const entries = scored.pending.map(({ id, body }) => ({ id, body, by: board.me, isAdmin: false }));
            const stored = { ...emptyPhone, board: { ...board, entries }, mark: 'scored' };
            const merged = mergePhone(scored, stored, new Set());
            const late = receive(merged, [], { board, mark: 'old' });

            expect(late.board).toBe(stored.board);
            expect(late.mark).toBe('scored');
            expect(late.pending).toStrictEqual([]);
            expect(fieldView(late, late.board ?? board, 1).score).toStrictEqual([0, 1]);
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
