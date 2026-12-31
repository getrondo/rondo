import { isDefined } from '@rnw-community/shared';

import { foldRecord } from '../record/fold-record';
import { nextTeams, openingPair, restingTeams, type NextTeams } from '../record/next-teams';

import type { EntryBody, Field, Pair } from '../record/interface/entry-body.interface';
import type { GameRecord, RecordedMatch } from '../record/interface/game-record.interface';
import type { BoardAnswer, BoardView, PhoneEntry } from './board-view.model';
import type { Clock, Done, Phone } from './phone.model';

const mostUndo = 20;
const idle: Clock = { startedAt: null, spentMs: 0 };

export interface Tap {
    readonly now: number;
    readonly newId: () => string;
}

export interface FieldView {
    readonly field: Field;
    readonly match: RecordedMatch | null;
    readonly teams: Pair;
    readonly score: Pair;
    readonly clock: Clock;
    readonly isBegun: boolean;
    readonly isGoalLimit: boolean;
    readonly next: NextTeams;
    readonly resting: readonly number[];
    readonly busy: readonly number[];
}

export const emptyPhone: Phone = {
    board: null,
    mark: null,
    pending: [],
    done: [],
    fields: [
        { clock: idle, pair: null },
        { clock: idle, pair: null }
    ]
};

const teamsOf = (board: BoardView): readonly number[] => board.teams.map(({ ordinal }) => ordinal);

let latest: { readonly board: BoardView; readonly pending: readonly PhoneEntry[]; readonly record: GameRecord } | null = null;

// The clock asks four times a second, and a long evening would drain the phone if every answer were worked out again
export const recordOf = (board: BoardView, pending: readonly PhoneEntry[]): GameRecord => {
    if (latest?.board !== board || latest.pending !== pending) {
        const own = pending.map(({ id, body }) => ({ id, body, by: board.me, isAdmin: board.isAdmin }));
        latest = { board, pending, record: foldRecord([...board.entries, ...own], teamsOf(board)) };
    }

    return latest.record;
};

const slotOf = (phone: Phone, field: Field) => phone.fields[field === 2 ? 1 : 0];

const withSlot = (phone: Phone, field: Field, slot: Phone['fields'][0]): Phone => ({
    ...phone,
    fields: field === 2 ? [phone.fields[0], slot] : [slot, phone.fields[1]]
});

const asPair = ([left, right]: readonly number[]): Pair => [left ?? 0, right ?? 0];

const pairToPlay = (board: BoardView, record: GameRecord, field: Field): Pair => {
    const teams = teamsOf(board);
    const last = record.matches.findLast(match => match.field === field);

    if (!isDefined(last)) {
        return asPair(openingPair(teams, field));
    }

    const { drawRule: rule, fieldCount } = board.rules;
    const next = nextTeams({ teams, matches: record.matches, match: last, rule, fieldCount });

    return next.kind === 'pair' ? next.teams : last.teams;
};

// Teams that play on the other pitch now
const busyTeams = (phone: Phone, board: BoardView, record: GameRecord, field: Field): readonly number[] => {
    if (board.rules.fieldCount < 2) {
        return [];
    }

    const other: Field = field === 1 ? 2 : 1;
    const { clock, pair } = slotOf(phone, other);
    const match = record.matches.findLast(entry => entry.field === other && !entry.isFinal);
    const hasClock = isDefined(clock.startedAt) || clock.spentMs > 0;

    return match?.teams ?? (hasClock ? (pair ?? pairToPlay(board, record, other)) : []);
};

const freePair = (board: BoardView, proposed: Pair, busy: readonly number[]): Pair => {
    const free = teamsOf(board).filter(team => !busy.includes(team));

    return proposed.some(team => busy.includes(team)) && free.length > 1 ? asPair(free) : proposed;
};

export const fieldView = (phone: Phone, board: BoardView, field: Field): FieldView => {
    const record = recordOf(board, phone.pending);
    const { clock, pair } = slotOf(phone, field);
    const { drawRule: rule, fieldCount, goalLimit } = board.rules;
    const match = record.matches.findLast(entry => entry.field === field && !entry.isFinal) ?? null;
    const busy = busyTeams(phone, board, record, field);
    const teams = match?.teams ?? pair ?? freePair(board, pairToPlay(board, record, field), busy);
    const score: Pair = match?.score ?? [0, 0];
    const ended: RecordedMatch = match ?? { id: '', by: board.me, teams, field, goals: [], score, isFinal: true, leaves: null };
    const matches = [...record.matches.filter(({ id }) => id !== match?.id), ended];

    return {
        field,
        match,
        teams,
        score,
        clock,
        isBegun: isDefined(match) || isDefined(clock.startedAt) || clock.spentMs > 0,
        isGoalLimit: isDefined(goalLimit) && Math.max(...score) >= goalLimit,
        next: nextTeams({ teams: teamsOf(board), matches, match: ended, rule, fieldCount }),
        resting: restingTeams(teamsOf(board), matches, fieldCount),
        busy
    };
};

const say = (phone: Phone, tap: Tap, bodies: readonly EntryBody[], done?: Done): Phone => ({
    ...phone,
    pending: [...phone.pending, ...bodies.map(body => ({ id: tap.newId(), happenedAt: tap.now, body }))],
    done: isDefined(done) ? [...phone.done, done].slice(-mostUndo) : phone.done
});

export const addGoal = (
    phone: Phone,
    board: BoardView,
    tap: Tap,
    { goalId, field, side }: { readonly goalId: string; readonly field: Field; readonly side: 0 | 1 }
): Phone => {
    const { match, teams } = fieldView(phone, board, field);
    const body: EntryBody = { kind: 'goal', matchId: match?.id ?? tap.newId(), teams, side, field };

    return {
        ...phone,
        pending: [...phone.pending, { id: goalId, happenedAt: tap.now, body }],
        done: [...phone.done, { kind: 'goal' as const, goalId, team: teams[side], field }].slice(-mostUndo)
    };
};

export const creditGoal = (
    phone: Phone,
    tap: Tap,
    goal: { readonly goalId: string; readonly scorerId: string | null; readonly assistId: string | null }
): Phone => say(phone, tap, [{ kind: 'credit', ...goal }]);

export const endMatch = (phone: Phone, board: BoardView, tap: Tap, options: { readonly field: Field; readonly leaves?: number }): Phone => {
    const { field, leaves } = options;
    const { match, teams, score, clock } = fieldView(phone, board, field);
    const matchId = match?.id ?? tap.newId();
    const bodies: readonly EntryBody[] = [
        { kind: 'score', matchId, teams, goals: score, field },
        ...(isDefined(leaves) ? [{ kind: 'leaves' as const, matchId, team: leaves }] : [])
    ];

    return withSlot(say(phone, tap, bodies, { kind: 'end', matchId, teams, field, clock }), field, { clock: idle, pair: null });
};

export const lastDone = ({ done }: Phone, field: Field): Done | undefined => done.findLast(entry => entry.field === field);

export const undoLast = (phone: Phone, tap: Tap, field: Field): Phone => {
    const last = lastDone(phone, field);

    if (!isDefined(last)) {
        return phone;
    }

    const rest: Phone = { ...phone, done: phone.done.filter(entry => entry !== last) };

    return last.kind === 'goal'
        ? say(rest, tap, [{ kind: 'remove', targetId: last.goalId }])
        : withSlot(say(rest, tap, [{ kind: 'reopen', matchId: last.matchId }]), last.field, { clock: last.clock, pair: last.teams });
};

export const choosePair = (phone: Phone, field: Field, pair: Pair): Phone => withSlot(phone, field, { ...slotOf(phone, field), pair });

export const spentOf = ({ startedAt, spentMs }: Clock, now: number): number =>
    spentMs + (isDefined(startedAt) ? Math.max(0, now - startedAt) : 0);

export const toggleClock = (phone: Phone, board: BoardView, field: Field, now: number): Phone => {
    const slot = slotOf(phone, field);
    const { startedAt } = slot.clock;
    const clock = isDefined(startedAt) ? { startedAt: null, spentMs: spentOf(slot.clock, now) } : { ...slot.clock, startedAt: now };

    // A running clock keeps its teams, whatever ends on the other pitch
    return withSlot(phone, field, { clock, pair: fieldView(phone, board, field).teams });
};

const endedOn = (record: GameRecord, field: Field): readonly RecordedMatch[] =>
    record.matches.filter(match => match.field === field && match.isFinal);

// Taps made while the request was on its way stay on the phone
export const receive = (phone: Phone, sent: readonly PhoneEntry[], answer: BoardAnswer): Phone => {
    const arrived = new Set(sent.map(({ id }) => id));
    const board = answer.board ?? phone.board;
    const next: Phone = {
        ...phone,
        board,
        mark: isDefined(answer.board) ? answer.mark : phone.mark,
        pending: phone.pending.filter(({ id }) => !arrived.has(id))
    };

    if (!isDefined(phone.board) || !isDefined(answer.board)) {
        return next;
    }

    const before = recordOf(phone.board, phone.pending);
    const after = recordOf(answer.board, next.pending);
    const slotAfter = (field: Field): Phone['fields'][0] => {
        const slot = slotOf(phone, field);
        const open = before.matches.findLast(match => match.field === field && !match.isFinal);
        const known = new Set(endedOn(before, field).map(({ id }) => id));
        // Without a goal the match has no id here yet, so its teams tell
        const isOver = endedOn(after, field).some(({ id, teams }) =>
            isDefined(open) ? id === open.id : !known.has(id) && slot.pair?.every(team => teams.includes(team)) === true
        );

        // Another phone ended the match whose clock still runs here
        return isOver ? { clock: idle, pair: null } : slot;
    };

    return { ...next, fields: [slotAfter(1), slotAfter(2)] };
};
