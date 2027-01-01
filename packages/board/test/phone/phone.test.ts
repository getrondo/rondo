import { describe, expect, it } from '@effect/vitest';
import { BoardViewSchema, PhoneSchema, DrawRuleEnum, WinRuleEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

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
    type RecordedMatchType,
    spentOf,
    suggestMatch,
    toggleClock,
    undoLast
} from '../../src/index.ts';
import { boardWith } from '../@generic/util/board-with.util.ts';

import type { TapInterface } from '../../src/phone/interface/tap.interface.ts';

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
            expect(fieldView(goalless, board, 1).final?.score).toStrictEqual([0, 0]);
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

    it.effect('keeps the final score and scorers offline and on other phones until the next match', () =>
        Effect.sync(() => {
            const board = boardWith(2, { goalLimit: 1 });
            const running = toggleClock(1)(choosePair(emptyPhone, 1, [2, 1]), board, tapAt(1000));
            const goalId = testId.entry('named');
            const scored = addGoal(1, 1, goalId)(running, board, tapAt());
            const ended = end(creditGoal(scored, tapAt(), { goalId, scorerId: board.me, assistId: null }), board);
            const entries = ended.pending.map(entry => ({ ...entry, by: board.me, isAdmin: false }));
            const saved = { ...board, entries };
            const synced = receive(ended, ended.pending, { mark: 'ended', board: saved });
            const result = {
                teams: [2, 1],
                score: [0, 1],
                final: { goals: [{ scorerId: board.me }] },
                match: null,
                isBegun: false,
                isGoalLimit: false
            };

            expect(fieldView(emptyPhone, saved, 1)).toMatchObject(result);
            const body = { kind: 'outcome', matchId: testId.match('card'), field: 1, teams: [1, 2], winner: 1 } as const;
            const card = { body, id: testId.entry('result'), by: board.me, isAdmin: false };
            expect(fieldView(emptyPhone, { ...board, entries: [...entries, card] }, 1).final).toBeNull();
            for (const [phone, game] of [
                [ended, board],
                [synced, saved]
            ] as const) {
                expect(fieldView(phone, game, 1)).toMatchObject(result);
                expect(end(phone, game)).toBe(phone);
                const reopened = undoLast(phone, tapAt(), 1);
                expect(fieldView(reopened, game, 1)).toMatchObject({ final: null, score: [0, 1], clock: { startedAt: 1000 } });
                const runningAgain = toggleClock(1)(phone, game, tapAt(2000));
                expect(fieldView(runningAgain, game, 1)).toMatchObject({ final: null, score: [0, 0], clock: { startedAt: 2000 } });
                const next = goal(phone, game, 0);
                expect(fieldView(next, game, 1)).toMatchObject({ final: null, teams: [2, 1], score: [1, 0] });
                expect(recordOf(game, next.pending).matches).toHaveLength(2);
                expect(fieldView(undoLast(next, tapAt(), 1), game, 1)).toMatchObject(result);
            }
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

            const active = addGoal(2, 1, testId.entry(tapAt().newId()))(phone, board, tapAt());
            const undone = undoLast(active, tapAt(), 1);
            expect(fieldView(undone, board, 2).score).toStrictEqual([0, 1]);
            expect(fieldView(undone, board, 1).teams).toStrictEqual([1, 2]);
            expect(undone).toBe(active);
            const entries = active.pending.map(({ id, body }) => ({ id, body, by: board.me, isAdmin: false }));
            const stale = choosePair({ ...phone, board }, 1, [1, 4]);
            const synced = receive(stale, phone.pending, { mark: 'live', board: { ...board, entries } });
            expect(fieldView(synced, synced.board ?? board, 1).teams).toStrictEqual([1, 2]);
            expect(fieldView(synced, synced.board ?? board, 2).teams).toStrictEqual([3, 4]);
            expect(undoLast(synced, tapAt(), 1)).toBe(synced);
            expect(new Set(pairs.map(pair => pair.join('-')))).toStrictEqual(new Set(['1-2', '3-4', '1-3', '2-4', '1-4', '2-3']));
        })
    );

    it.effect('keeps both phones’ goals but shows a shared team on just one pitch after sync', () =>
        Effect.sync(() => {
            const board = boardWith(5, { fieldCount: 2 });
            const left = goal(choosePair(emptyPhone, 1, [1, 5]), board, 0);
            const right = addGoal(2, 1, testId.entry('other'))(choosePair(emptyPhone, 2, [3, 5]), board, tapAt());
            const entries = [...right.pending, ...left.pending].map(({ id, body }) => ({ id, body, by: board.me, isAdmin: false }));
            const merged = { ...board, entries };

            for (const phone of [left, right]) {
                const synced = receive(phone, phone.pending, { mark: 'live', board: merged });
                const first = fieldView(synced, merged, 1);
                const second = fieldView(synced, merged, 2);
                expect(new Set([...first.teams, ...second.teams]).size).toBe(4);
                expect(first).toMatchObject({ teams: [1, 5], match: { teams: [1, 5] }, score: [1, 0] });
                expect(second).toMatchObject({ teams: [3, 4], match: null, score: [0, 0] });
                const replacement = addGoal(2, 0, testId.entry(tapAt().newId()))(synced, merged, tapAt());
                const finished = end(replacement, merged);
                const again = addGoal(2, 1, testId.entry(tapAt().newId()))(finished, merged, tapAt());
                expect(fieldView(again, merged, 2)).toMatchObject({ teams: [3, 4], score: [1, 1] });
                const done = endMatch(2, 3)(again, merged, tapAt());
                expect(fieldView(done, merged, 2).match).toBeNull();
                const history = recordOf(merged, done.pending).matches;
                expect(history).toContainEqual(expect.objectContaining({ teams: [3, 5], score: [0, 1], isFinal: false }));
                expect(history).toContainEqual(expect.objectContaining({ teams: [3, 4], score: [1, 1], isFinal: true }));
                expect(recordOf(merged, synced.pending).matches.map(match => match.teams)).toEqual([
                    [3, 5],
                    [1, 5]
                ]);
            }
        })
    );

    it.effect('keeps the newer match on both phones when a disabled pitch returns with a shared team', () =>
        Effect.sync(() => {
            const board = boardWith(5, { fieldCount: 2 });
            const old = addGoal(2, 1, testId.entry('old-pitch'))(choosePair(emptyPhone, 2, [3, 5]), board, tapAt());
            const entries = old.pending.map(({ id, body }) => ({ id, body, by: board.me, isAdmin: false }));
            const single = { ...boardWith(5), entries };
            const stopped = receive(old, old.pending, { mark: 'live', board: single });
            const current = goal(choosePair(emptyPhone, 1, [1, 5]), single, 0);
            const merged = {
                ...board,
                entries: [...entries, ...current.pending.map(({ id, body }) => ({ id, body, by: board.me, isAdmin: false }))]
            };
            for (const phone of [stopped, current]) {
                const synced = receive(phone, phone.pending, { mark: 'live', board: merged });
                expect(fieldView(synced, merged, 1)).toMatchObject({ teams: [1, 5], score: [1, 0] });
                expect(fieldView(synced, merged, 2)).toMatchObject({ teams: [3, 4], match: null });
                expect(recordOf(merged, synced.pending).matches).toHaveLength(2);
            }
        })
    );

    it.effect('uses the last start in merged order when an older phone uploads late on the same pitch', () =>
        Effect.sync(() => {
            const board = boardWith(4);
            const older = addGoal(1, 1, testId.entry('older'))(choosePair(emptyPhone, 1, [1, 3]), board, tapAt(100));
            const newer = addGoal(1, 0, testId.entry('newer'))(emptyPhone, board, tapAt(200));
            const entries = [...newer.pending, ...older.pending].map(({ id, body }) => ({ id, body, by: board.me, isAdmin: false }));
            const merged = { ...board, entries };
            const synced = receive(newer, newer.pending, { mark: 'live', board: merged });
            expect(fieldView(synced, merged, 1)).toMatchObject({ teams: [1, 3], score: [0, 1] });
            const running = toggleClock(1)(synced, merged, tapAt(300));
            const ended = end(synced, merged);
            const final = [...entries, ...ended.pending.map(({ id, body }) => ({ id, body, by: board.me, isAdmin: false }))];
            const received = receive(running, [], { mark: 'live', board: { ...merged, entries: final } });
            expect(fieldView(received, received.board ?? merged, 1)).toMatchObject({ match: null, isBegun: false });
        })
    );

    it.effect('releases the disabled pitch on sync for rotation and undo without dropping its goals', () =>
        Effect.sync(() => {
            const board = boardWith(4, { fieldCount: 2 });
            const left = end(goal(emptyPhone, board, 0), board);
            const right = addGoal(2, 1, testId.entry('elsewhere'))(choosePair(emptyPhone, 2, [2, 3]), board, tapAt());
            const entries = [...left.pending, ...right.pending].map(({ id, body }) => ({ id, body, by: board.me, isAdmin: false }));
            const single = { ...boardWith(4), entries };
            const synced = receive(left, left.pending, { mark: 'live', board: single });

            expect(fieldView(synced, single, 1)).toMatchObject({ busy: [], teams: [1, 3] });
            const reopened = undoLast(synced, tapAt(), 1);
            expect(fieldView(reopened, single, 1)).toMatchObject({ teams: [1, 2], score: [1, 0] });
            expect(recordOf(single, reopened.pending).matches.at(-1)).toMatchObject({ field: 2, score: [0, 1] });
        })
    );

    it.effect('never proposes a team that still plays on the other pitch', () =>
        Effect.sync(() => {
            const board = boardWith(4, { fieldCount: 2 });
            const ended = end(addGoal(2, 0, testId.entry(tapAt().newId()))(goal(emptyPhone, board, 0), board, tapAt()), board);
            const both = endMatch(2)(ended, board, tapAt());

            expect(fieldView(ended, board, 1)).toMatchObject({ teams: [1, 2], busy: [3, 4] });
            expect(fieldView(both, board, 1).teams).toStrictEqual([1, 3]);

            expect(fieldView(ended, board, 2).next).toStrictEqual({ kind: 'pair', teams: fieldView(both, board, 2).teams });
            expect(fieldView(ended, board, 1).waiting).toBe(true);
            expect(toggleClock(1)(ended, board, tapAt(0))).toBe(ended);
            expect(goal(ended, board, 0)).toBe(ended);
            expect(end(ended, board)).toBe(ended);
            expect(fieldView(both, board, 1).waiting).toBe(false);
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

it.effect('opens a board and a saved phone from before win rules', () =>
    Effect.gen(function* () {
        const board = { ...boardWith(3), rules: { minutes: 7, goalLimit: 2, fieldCount: 1, drawRule: 'players_decide' } };
        expect((yield* Schema.decodeUnknownEffect(BoardViewSchema)(board)).rules.winRule).toBe('winner_stays');
        expect((yield* Schema.decodeUnknownEffect(PhoneSchema)({ ...emptyPhone, board })).board?.rules.winRule).toBe('winner_stays');
    })
);

const scenarios = [3, 4, 5, 6].flatMap(teams =>
    [1, 2].flatMap(booked => Object.values(WinRuleEnum).map(winRule => ({ teams, booked, winRule })))
);

it.effect.each(scenarios)('$teams teams, $booked pitches, $winRule share one queue', ({ teams, booked, winRule }) =>
    Effect.sync(() => {
        const fieldCount = teams < 4 ? 1 : booked;
        const board = boardWith(teams, { fieldCount, winRule });
        const pairs = new Set<string>();
        const outcomes: RecordedMatchType[] = [];
        const ordinals = board.teams.map(team => team.ordinal);
        const appearances = board.teams.map(() => 0);
        const roundRobin = winRule === WinRuleEnum.ROUND_ROBIN || (teams === 4 && fieldCount === 2);
        let phone = emptyPhone;
        for (let turn = 0; turn < 30; turn += 1) {
            const field = turn % fieldCount === 0 ? 1 : 2;
            const view = fieldView(phone, board, field);
            const card = suggestMatch({ teams: ordinals, record: { matches: outcomes, active: new Map() }, rules: board.rules }, field);
            expect(card.teams).toStrictEqual(view.teams);
            expect(card.ask).toBeNull();
            outcomes.push({
                id: testId.match(`m${turn}`),
                by: board.me,
                field,
                teams: card.teams,
                score: null,
                winner: card.teams[0],
                goals: [],
                isFinal: true,
                leaves: null
            });
            const other = fieldCount === 2 ? fieldView(phone, board, field === 1 ? 2 : 1).teams : [];
            expect(new Set([...view.teams, ...view.resting, ...other]).size).toBe(teams);
            expect(view.resting).toHaveLength(teams - fieldCount * 2);
            const pair = view.teams.toSorted().join('-');
            if (roundRobin && fieldCount === 1 && turn < (teams * (teams - 1)) / 2) {
                expect(pairs.has(pair)).toBe(false);
            }
            pairs.add(pair);
            for (const team of view.teams) {
                appearances[team - 1] = (appearances[team - 1] ?? 0) + 1;
            }
            const scored = addGoal(field, 0, testId.entry(tapAt().newId()))(phone, board, tapAt());
            if (fieldCount === 2) {
                const waiting = field === 1 ? 2 : 1;
                expect(fieldView(scored, board, waiting).teams).toStrictEqual(other);
                const undone = undoLast(scored, tapAt(), waiting);
                const playing = fieldView(undone, board, field);
                expect(new Set([...playing.teams, ...playing.busy]).size).toBe(4);
            }
            phone = endMatch(field)(scored, board, tapAt());
            const next = fieldView(phone, board, field);
            if (!roundRobin) {
                const limit = winRule === WinRuleEnum.TWO_IN_A_ROW ? 2 : 3;
                const capped = winRule !== WinRuleEnum.WINNER_STAYS && (Math.floor(turn / fieldCount) + 1) % limit === 0;
                expect(next.teams.includes(view.teams[0])).toBe(!capped);
                expect(next.teams.includes(view.teams[1])).toBe(capped && view.resting.length === 1);
                expect(next.teams).toContain(view.resting[0]);
            }
        }
        if (roundRobin) {
            expect(pairs.size).toBe((teams * (teams - 1)) / 2);
            expect(Math.max(...appearances) - Math.min(...appearances)).toBeLessThanOrEqual(2);
        }
    })
);

it.effect.each([5, 6])('allocates the oldest of %i teams by finish order when both pitches score', teams =>
    Effect.sync(() => {
        const board = boardWith(teams, { fieldCount: 2 });
        const first = goal(emptyPhone, board, 0);
        const running = addGoal(2, 0, testId.entry(tapAt().newId()))(first, board, tapAt());
        expect(fieldView(running, board, 1).next.kind).toBe('shared');
        expect(fieldView(running, board, 2).next.kind).toBe('shared');
        const oneOver = endMatch(2)(running, board, tapAt());
        expect(fieldView(oneOver, board, 2).teams).toStrictEqual([3, 5]);
        expect(fieldView(oneOver, board, 1).next.kind).toBe('pair');
        const bothOver = end(oneOver, board);
        expect(fieldView(bothOver, board, 2).teams).toStrictEqual([3, 5]);
        expect(fieldView(bothOver, board, 1).teams).toStrictEqual([1, teams === 6 ? 6 : 4]);
    })
);

it.effect.each([5, 6])('keeps waiting pairs stable with %i teams when the other pitch starts', count =>
    Effect.sync(() => {
        for (const winRule of [WinRuleEnum.WINNER_STAYS, WinRuleEnum.ROUND_ROBIN]) {
            const board = boardWith(count, { fieldCount: 2, winRule });
            let phone = emptyPhone;
            for (let turn = 0; turn < 15; turn += 1) {
                const field = turn % 2 === 0 ? 2 : 1;
                const other = field === 2 ? 1 : 2;
                const waiting = fieldView(phone, board, other).teams;
                const started = toggleClock(field)(phone, board, tapAt(turn));
                expect(fieldView(started, board, other).teams).toStrictEqual(waiting);
                const scored = addGoal(field, 0, testId.entry(tapAt().newId()))(started, board, tapAt());
                phone = endMatch(field)(scored, board, tapAt());
                const again = toggleClock(field)(phone, board, tapAt(turn + 1));
                expect(fieldView(again, board, other).teams).toStrictEqual(fieldView(phone, board, other).teams);
            }
        }
    })
);
