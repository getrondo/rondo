import { describe, expect, it } from '@effect/vitest';
import { testId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';

import { emptyPhone, fieldView, receive, recordOf, toggleClock, type EntryType, type PairType } from '../../src/index.ts';
import { boardWith } from '../@generic/util/board-with.util.ts';

const board = boardWith(3, { goalLimit: 1 });
const field = 1;
const first = { teams: [1, 2], field } as const;
const second = { teams: [1, 3], field, matchId: testId.match('second') } as const;
const say = (id: string, happenedAt: number, body: EntryType['body']): EntryType => ({
    id: testId.entry(id),
    happenedAt,
    by: board.me,
    isAdmin: false,
    body
});
const card = (time: number) => say('card', time, { kind: 'outcome', ...first, matchId: testId.match('card'), winner: 1 });
const scored = (goals: PairType, time = 0) => say('score', time, { kind: 'score', ...first, matchId: testId.match('board'), goals });
const typed = (goals: PairType) =>
    say('typed', 0, {
        kind: 'score',
        field,
        teams: [2, 1],
        matchId: testId.match('card'),
        goals,
        card: true
    });
const read = (...entries: EntryType[]) => recordOf({ ...board, entries }, []);
const other = say('second', 52_000, { kind: 'outcome', ...second, winner: 3 });

describe('distinct board and card finishes', () => {
    it.effect('keeps the first position and the next pair when a phone uploads the first match after the second', () =>
        Effect.sync(() => {
            const posted = { ...board, entries: [card(0), other] };
            const merged = { ...board, entries: [...posted.entries, scored([1, 0], 1000)] };
            expect(recordOf(merged, []).matches.map(match => match.id)).toEqual(['board', 'second']);
            expect(fieldView(emptyPhone, merged, field).teams).toEqual(fieldView(emptyPhone, posted, field).teams);
            const goal = say('goal', 30_000, { kind: 'goal', ...second, side: 1 });
            const live = read(card(0), goal, scored([1, 0], 1000));
            expect(live.matches.map(match => match.id)).toEqual(['board', 'second']);
            expect(live.active.get(1)).toMatchObject({ id: 'second', score: [0, 1] });
        })
    );

    it.effect('preserves the clock on a second phone already timing the next pair', () =>
        Effect.sync(() => {
            const posted = { ...board, me: testId.person('p21'), entries: [card(0)] };
            const running = toggleClock(1)({ ...emptyPhone, board: posted }, posted, { now: 5000, newId: () => 'unused' });
            const merged = { ...posted, entries: [...posted.entries, scored([1, 0], 1000)] };
            const synced = receive(running, [], { board: merged, mark: 'next' });
            expect(synced.fields[0]).toMatchObject({ pair: [1, 3], clock: { startedAt: 5000 } });
        })
    );

    it.effect('clears the next clock when a result is undone and the other winner is entered between syncs', () =>
        Effect.sync(() => {
            const posted = { ...board, entries: [card(0)] };
            const running = toggleClock(1)({ ...emptyPhone, board: posted }, posted, { now: 5000, newId: () => 'unused' });
            const undo = say('undo', 6000, { kind: 'remove', targetId: testId.match('card') });
            const blue = say('blue', 7000, { kind: 'outcome', ...first, matchId: testId.match('blue'), winner: 2 });
            const next = { ...posted, entries: [...posted.entries, undo, blue] };
            expect(receive(running, [], { board: next, mark: 'next' }).fields[0]).toEqual(emptyPhone.fields[0]);
        })
    );

    it.effect('clears the clock when an older match is removed and a different pair finishes in one sync', () =>
        Effect.sync(() => {
            const posted = { ...board, entries: [card(0), other] };
            const running = toggleClock(1)({ ...emptyPhone, board: posted }, posted, { now: 60_000, newId: () => 'unused' });
            const remove = say('remove', 61_000, { kind: 'remove', targetId: testId.match('card') });
            const third = say('third', 62_000, { kind: 'outcome', teams: [3, 2], field, matchId: testId.match('third'), winner: 2 });
            const next = { ...posted, entries: [...posted.entries, remove, third] };
            expect(receive(running, [], { board: next, mark: 'next' }).fields[0]).toEqual(emptyPhone.fields[0]);
        })
    );

    it.effect('keeps a new two-team match when a goal was scored after the card finish', () =>
        Effect.sync(() => {
            const evening = boardWith(2, { minutes: 90 });
            const goal = say('goal', 10_000, { kind: 'goal', ...first, matchId: testId.match('board'), side: 0 });
            const phone = [goal, scored([1, 0], 100_000)];
            const matches = (time: number) => recordOf({ ...evening, entries: [card(time), ...phone] }, []).matches;
            expect(matches(0)).toMatchObject([{ id: 'card' }, { id: 'board', score: [1, 0] }]);
            expect(matches(10_000)).toMatchObject([{ id: 'board' }]);
        })
    );

    it.effect('keeps a one-goal rematch 106 seconds later when a match finished in between on this field', () =>
        Effect.sync(() => {
            const rematch = scored([1, 0], 106_000);
            expect(read(card(0), other, rematch).matches).toHaveLength(3);
            const parallel = say('parallel', 52_000, { kind: 'outcome', ...second, field: 2, winner: 3 });
            expect(read(card(0), parallel, rematch).matches).toHaveLength(2);
        })
    );

    it.effect('caps the window at two minutes even for a two-team booking with a two-goal limit', () =>
        Effect.sync(() => {
            const evening = boardWith(2, { minutes: 90, goalLimit: 2 });
            const count = (delay: number) => recordOf({ ...evening, entries: [card(delay), scored([2, 0])] }, []).matches.length;
            expect(count(120_000)).toBe(1);
            expect(count(120_001)).toBe(2);
            expect(count(180_000)).toBe(2);
            expect(count(1_800_000)).toBe(2);
        })
    );

    it.effect('requires equal typed scores in team order and leaves live scorers on their own match', () =>
        Effect.sync(() => {
            expect(read(typed([1, 3]), scored([1, 0])).matches).toHaveLength(2);
            expect(read(typed([1, 1]), scored([0, 0])).matches).toHaveLength(2);
            expect(read(typed([1, 3]), scored([3, 1])).matches).toMatchObject([{ id: 'board' }]);
            const goal = say('goal', 0, { kind: 'goal', ...first, matchId: testId.match('card'), side: 0 });
            const credit = say('credit', 0, { kind: 'credit', goalId: goal.id, scorerId: board.me, assistId: null });
            const confirmed = say('confirmed', 1, { kind: 'score', ...first, matchId: testId.match('card'), goals: [1, 0], card: true });
            const record = read(goal, credit, confirmed, scored([1, 0]));
            expect(record.matches).toMatchObject([{ id: 'card', goals: [{ scorerId: board.me }] }, { id: 'board' }]);
            expect(record.totals.get(board.me)).toBe(1);
        })
    );

    it.effect('keeps the corrected card winner when an older phone uploads a conflicting finish', () =>
        Effect.sync(() => {
            const correction = say('correct-card', 1000, { kind: 'outcome', ...first, matchId: testId.match('card'), winner: 2 });
            expect(read(card(0), correction, scored([1, 0])).matches).toMatchObject([{ winner: 2 }, { score: [1, 0] }]);
            const update = say('correct-board', 2000, { kind: 'score', ...first, matchId: testId.match('board'), goals: [0, 1] });
            expect(read(card(0), correction, scored([1, 0]), update).matches).toMatchObject([{ id: 'board', score: [0, 1] }]);
            expect(read(typed([1, 0]), scored([1, 0]), update).matches).toMatchObject([{ id: 'board', score: [0, 1] }]);
        })
    );

    it.effect('shows an open objection to the card until it is resolved', () =>
        Effect.sync(() => {
            const correction = say('objection', 1000, { kind: 'outcome', ...first, matchId: testId.match('card'), winner: 2 });
            const entries = [card(0), { ...correction, by: testId.person('p21') }, scored([1, 0])];
            expect(read(...entries)).toMatchObject({ matches: [{ id: 'card' }, { id: 'board' }], waiting: [{ entryId: correction.id }] });
            const declined = say('no', 2000, { kind: 'decline', entryId: correction.id });
            expect(read(...entries, declined)).toMatchObject({ matches: [{ id: 'board' }], waiting: [] });
        })
    );

    it.effect('accepts a card correction before upload and keeps the match single after correcting the board', () =>
        Effect.sync(() => {
            const correction = say('correct-card', 1000, { kind: 'outcome', ...first, matchId: testId.match('card'), winner: 2 });
            const finish = scored([0, 1]);
            const updated = say('correct-board', 2000, { kind: 'score', ...first, matchId: testId.match('board'), goals: [1, 1] });
            expect(read(card(0), correction, finish).matches).toMatchObject([{ id: 'board', score: [0, 1] }]);
            expect(read(card(0), correction, finish, updated).matches).toMatchObject([{ id: 'board', score: [1, 1] }]);
            expect(read(card(0), scored([1, 0]), updated).matches).toMatchObject([{ id: 'board', score: [1, 1] }]);
        })
    );
});
