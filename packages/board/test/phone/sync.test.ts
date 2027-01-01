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
            expect(standingsOf([1, 2, 3], matches)).toContainEqual({ team: 1, played: 1, points: 3, scored: 2, missed: 0 });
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
                            const remaining = new Set(recordOf(board, []).matches.map(match => match.id));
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
                            const views = phones.map((phone, index) => {
                                const own = { ...board, me: testId.person(index === 0 ? 'p11' : 'p21'), isAdmin: true };
                                const merged = sync(phone, own);
                                phones[index] = merged;
                                const visible = fields.map(field => fieldView(merged, own, field));
                                expect(new Set(visible.flatMap(view => view.teams)).size).toBe(fieldCount * 2);
                                for (const { match } of visible) {
                                    if (match) {
                                        expect(superseded.has(match.id)).toBe(false);
                                    }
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
