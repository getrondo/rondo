import { describe, expect, it } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { testId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';

import {
    type EntryType,
    addGoal,
    choosePair,
    emptyPhone,
    endMatch,
    fieldView,
    receive,
    recordOf,
    standingsOf,
    toggleClock,
    undoLast
} from '../../src/index.ts';
import { boardWith } from '../@generic/util/board-with.util.ts';

import type { BoardViewSchema, PhoneSchema, MatchIdType } from '@rondo/contracts';

type Phone = typeof PhoneSchema.Type;
type Board = typeof BoardViewSchema.Type;

const sent = (phone: Phone, board: Board): EntryType[] => phone.pending.map(({ id, body }) => ({ id, body, by: board.me, isAdmin: true }));
const sync = (phone: Phone, board: Board) => receive(phone, phone.pending, { mark: 'sync', board });
const tap = { now: 1, newId: () => 'first' };
const parallel = () => {
    const board = boardWith(5, { fieldCount: 2 });
    const old = addGoal(2, 1, testId.entry('old'))(choosePair(emptyPhone, 2, [3, 5]), board, tap);
    const fresh = addGoal(1, 0, testId.entry('new'))(choosePair(emptyPhone, 1, [1, 5]), board, { ...tap, newId: () => 'second' });
    const ended = endMatch(1)(fresh, board, { ...tap, newId: () => 'finish' });
    return { old, board: { ...board, entries: [...sent(old, board), ...sent(ended, board)] } };
};

describe('two phones on the same board', () => {
    it.effect('lets a waiting pitch choose 1–4 offline and keeps its goal when pitch two catches up', () =>
        Effect.sync(() => {
            const board = boardWith(4, { fieldCount: 2 });
            const scored = addGoal(1, 0, testId.entry('red'))(emptyPhone, board, tap);
            const first = endMatch(1)(scored, board, { ...tap, newId: () => 'end-first' });
            const waiting = fieldView(first, board, 1);
            expect(waiting).toMatchObject({ waiting: true, isBegun: false, canChange: true, busy: [3, 4] });
            expect(waiting.pairs).toHaveLength(6);
            expect(waiting.pairs).toContainEqual([1, 4]);

            const chosen = choosePair(first, 1, [1, 4]);
            expect(fieldView(chosen, board, 1)).toMatchObject({ waiting: false, teams: [1, 4] });
            const started = toggleClock(1)(chosen, board, tap);
            const next = addGoal(1, 1, testId.entry('yellow'))(started, board, { ...tap, newId: () => 'next' });
            expect(next.pending.at(-1)?.body).toMatchObject({ kind: 'goal', field: 1, teams: [1, 4], side: 1 });

            const other = addGoal(2, 1, testId.entry('other-yellow'))(emptyPhone, board, { ...tap, newId: () => 'other' });
            const second = endMatch(2)(other, board, { ...tap, newId: () => 'end-other' });
            const merged = { ...board, entries: [...sent(second, board), ...sent(next, board)] };
            const synced = sync(next, merged);
            expect(synced.pending).toHaveLength(0);
            expect(recordOf(merged, synced.pending).matches).toMatchObject([
                { field: 2, teams: [3, 4], score: [0, 1], isFinal: true },
                { field: 1, teams: [1, 2], score: [1, 0], isFinal: true },
                { field: 1, teams: [1, 4], score: [0, 1], isFinal: false }
            ]);
            expect(fieldView(synced, merged, 1)).toMatchObject({ teams: [1, 4], score: [0, 1], clock: { startedAt: 1 } });
            expect(fieldView(synced, merged, 2).teams).toStrictEqual([2, 3]);
        })
    );

    it.effect('reserves only started matches for manual selection and allows an explicit rematch while waiting', () =>
        Effect.sync(() => {
            const board = boardWith(4, { fieldCount: 2 });
            const red = addGoal(1, 0, testId.entry('red'))(emptyPhone, board, tap);
            const ended = endMatch(1)(red, board, { ...tap, newId: () => 'end' });
            const timed = toggleClock(2)(ended, board, tap);
            const paused = toggleClock(2)(timed, board, { ...tap, now: 2 });
            const goal = addGoal(2, 1, testId.entry('yellow'))(ended, board, { ...tap, newId: () => 'other' });
            for (const phone of [timed, paused, goal]) {
                expect(fieldView(phone, board, 1)).toMatchObject({ waiting: true, canChange: true, pairs: [[1, 2]] });
                expect(fieldView(choosePair(phone, 1, [1, 2]), board, 1).waiting).toBe(false);
            }
            const pinned = choosePair(emptyPhone, 1, [1, 2]);
            expect(fieldView(pinned, board, 2).pairs).toContainEqual([1, 4]);
            const changed = choosePair(pinned, 2, [1, 4]);
            expect(fieldView(changed, board, 2).teams).toStrictEqual([1, 4]);
            expect(fieldView(changed, board, 1).teams).toStrictEqual([2, 3]);
        })
    );

    it.effect('keeps manual selection open after a draw several matches ahead on six teams', () =>
        Effect.sync(() => {
            const board = boardWith(6, { fieldCount: 2 });
            let serial = 0;
            const event = {
                now: 1,
                newId: () => {
                    serial += 1;
                    return String(serial);
                }
            };
            let phone = emptyPhone;
            for (const side of [0, 1, 0] as const) {
                phone = addGoal(1, side, testId.entry(event.newId()))(phone, board, event);
                phone = endMatch(1)(phone, board, event);
            }
            phone = endMatch(1)(phone, board, event);
            const view = fieldView(phone, board, 1);
            expect(view.canChange).toBe(true);
            expect(view.pairs).toHaveLength(15);
            const next = choosePair(phone, 1, [3, 4]);
            const played = addGoal(1, 1, testId.entry(event.newId()))(next, board, event);
            expect(fieldView(played, board, 1)).toMatchObject({ teams: [3, 4], score: [0, 1] });
        })
    );

    it.effect('restores the original match when another phone undoes its duplicate first goal', () =>
        Effect.sync(() => {
            const board = boardWith(3);
            const other = { ...board, me: testId.person('p21') };
            const first = addGoal(1, 0, testId.entry('goal-a'))(emptyPhone, board, tap);
            const duplicate = addGoal(1, 0, testId.entry('goal-b'))(emptyPhone, other, { ...tap, newId: () => 'second' });
            const merged = { ...board, entries: [...sent(first, board), ...sent(duplicate, other)] };
            const a = sync(first, merged);
            const b = sync(duplicate, { ...merged, me: other.me });
            const undo = undoLast(b, { ...tap, newId: () => 'undo' }, 1);
            const corrected = { ...merged, entries: [...merged.entries, ...sent(undo, other)] };
            const restored = sync(a, corrected);
            expect(fieldView(restored, corrected, 1)).toMatchObject({ match: { id: 'first' }, score: [1, 0] });
            const next = addGoal(1, 0, testId.entry('goal-c'))(restored, corrected, { ...tap, newId: () => 'third' });
            const done = endMatch(1)(next, corrected, { ...tap, newId: () => 'end' });
            const final = { ...corrected, entries: [...corrected.entries, ...sent(done, board)] };
            const { matches } = recordOf(final, []);
            expect(matches).toHaveLength(1);
            expect(matches[0]).toMatchObject({ id: 'first', isFinal: true, score: [2, 0] });
            expect(standingsOf([1, 2, 3], matches)).toContainEqual({
                team: 1,
                played: 1,
                points: 3,
                scored: 2,
                missed: 0,
                hasAllScores: true
            });
        })
    );

    it.effect('keeps the older match off the other pitch after the newer one ends', () =>
        Effect.sync(() => {
            const { old, board } = parallel();
            const view = fieldView(sync(old, board), board, 2);
            expect(view).toMatchObject({ match: null, isBegun: false, score: [0, 0] });
            expect(recordOf(board, []).matches).toHaveLength(2);
            const single = {
                ...boardWith(5),
                entries: board.entries.map(entry => {
                    const { body } = entry;
                    if (body.kind !== 'score' && body.kind !== 'goal') {
                        return entry;
                    }
                    const field = body.field === 1 ? (2 as const) : (1 as const);
                    return { ...entry, body: { ...body, field } };
                })
            };
            expect(fieldView(emptyPhone, single, 1).match).toBeNull();
        })
    );
    it.effect('clears a superseded clock and pinned teams even when the new match has already ended', () =>
        Effect.sync(() => {
            const { old, board } = parallel();
            const running = toggleClock(2)(old, old.board ?? board, tap);
            expect(sync(running, board).fields[1]).toEqual(emptyPhone.fields[1]);
        })
    );
    it.effect('does not count the second finish of a reopened match as a later start', () =>
        Effect.sync(() => {
            const board = boardWith(4);
            const first = testId.match('first');
            const next = testId.match('next');
            const score = { kind: 'score', matchId: first, field: 1, teams: [1, 2], goals: [1, 0] } as const;
            const bodies = [
                score,
                { kind: 'goal', matchId: next, field: 1, teams: [1, 3], side: 0 },
                { kind: 'reopen', matchId: first },
                score
            ] as const;
            const entries = bodies.map((body, index) => ({ id: testId.entry(String(index)), by: board.me, isAdmin: true, body }));
            expect(fieldView(emptyPhone, { ...board, entries }, 1)).toMatchObject({ match: { id: next }, score: [1, 0] });
        })
    );
    it.effect.each([...Array.from({ length: 60 }, (_, index) => index + 1), 167])(
        'converges after online and offline starts, goals, ends and undos with seed %i',
        initial =>
            Effect.sync(() => {
                let seed = initial;
                let serial = 0;
                const random = (max: number) => {
                    seed = (seed * 16_807) % 2_147_483_647;
                    return seed % max;
                };
                const newId = () => {
                    serial += 1;
                    return String(serial);
                };
                for (const count of [3, 4, 5, 6]) {
                    for (const fieldCount of [1, 2] as const) {
                        if (count < 4 && fieldCount === 2) {
                            continue;
                        }
                        let board = boardWith(count, { fieldCount });
                        const phones: [Phone, Phone] = [
                            { ...emptyPhone, board },
                            { ...emptyPhone, board: { ...board, me: testId.person('p21') } }
                        ];
                        const fields = fieldCount === 1 ? ([1] as const) : ([1, 2] as const);
                        let offline = false;
                        const reconcile = () => {
                            if (offline) {
                                return;
                            }
                            const order = random(2) === 0 ? phones : phones.toReversed();
                            const entries = [...board.entries, ...order.flatMap(phone => sent(phone, phone.board ?? board))];
                            board = { ...board, entries };
                            const superseded = new Set<MatchIdType>();
                            const { matches } = recordOf(board, []);
                            const remaining = new Set(matches.map(match => match.id));
                            const starts = new Map<MatchIdType, { readonly field: number; readonly teams: readonly number[] }>();
                            const goals = new Set<string>();
                            for (const { id, body } of entries) {
                                if (body.kind === 'goal') {
                                    goals.add(id);
                                }
                                if (body.kind === 'remove') {
                                    goals.delete(body.targetId);
                                }
                                if (
                                    (body.kind === 'goal' || body.kind === 'score') &&
                                    remaining.has(body.matchId) &&
                                    !starts.has(body.matchId)
                                ) {
                                    for (const [prior, playing] of starts) {
                                        if (playing.field === body.field || playing.teams.some(team => body.teams.includes(team))) {
                                            superseded.add(prior);
                                        }
                                    }
                                    starts.set(body.matchId, body);
                                }
                            }
                            // A later start displaced every earlier match on its field, even when that later match has ended
                            const expected = new Map(
                                matches.filter(match => !match.isFinal && !superseded.has(match.id)).map(match => [match.field, match.id])
                            );
                            const views = phones.map((phone, index) => {
                                const own = { ...board, me: testId.person(index === 0 ? 'p11' : 'p21'), isAdmin: true };
                                const merged = sync(phone, own);
                                phones[index] = merged;
                                const visible = fields.map(field => fieldView(merged, own, field));
                                expect(new Set(visible.flatMap(view => view.teams)).size).toBe(fieldCount * 2);
                                for (const { field, match } of visible) {
                                    expect(match?.id).toBe(expected.get(field));
                                }
                                const recorded = recordOf(own, merged.pending).matches.flatMap(match => match.goals.map(goal => goal.id));
                                expect(new Set(recorded)).toEqual(goals);
                                return visible.map(({ teams, score }) => ({ teams, score }));
                            });
                            const pinned = phones.some(phone =>
                                phone.fields.some(({ pair, clock }) => isDefined(pair) || isDefined(clock.startedAt) || clock.spentMs > 0)
                            );
                            if (!pinned) {
                                expect(views[0]).toEqual(views[1]);
                            }
                        };
                        for (let now = 1; now <= 60; now += 1) {
                            const index = random(2) === 0 ? 0 : 1;
                            const phone = phones[index];
                            const current = phone.board ?? board;
                            const field = random(fieldCount) === 0 ? 1 : 2;
                            const event = { now, newId };
                            switch (random(7)) {
                                case 0: {
                                    phones[index] = toggleClock(field)(phone, current, event);
                                    break;
                                }
                                case 1: {
                                    phones[index] = endMatch(field)(phone, current, event);
                                    break;
                                }
                                case 2: {
                                    phones[index] = undoLast(phone, event, field);
                                    break;
                                }
                                case 3: {
                                    offline = !offline;
                                    break;
                                }
                                case 4: {
                                    reconcile();
                                    break;
                                }
                                default: {
                                    phones[index] = addGoal(field, random(2) === 0 ? 0 : 1, testId.entry(newId()))(phone, current, event);
                                }
                            }
                        }
                        offline = false;
                        reconcile();
                    }
                }
            })
    );
});
