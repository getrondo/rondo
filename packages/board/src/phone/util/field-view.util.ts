import { isDefined } from '@rnw-community/shared';

import { nextTeams } from '../../game/util/next-teams.util.ts';
import { openingPair } from '../../game/util/opening-pair.util.ts';
import { restingTeams } from '../../game/util/resting-teams.util.ts';

import { recordOf } from './record-of.util.ts';
import { slotOf } from './slot-of.util.ts';
import { teamsOf } from './teams-of.util.ts';

import type { GameRecordInterface } from '../../game/interface/game-record.interface.ts';
import type { RecordedMatchInterface } from '../../game/interface/recorded-match.interface.ts';
import type { FieldType } from '../../game/type/field.type.ts';
import type { PairType } from '../../game/type/pair.type.ts';
import type { FieldViewInterface } from '../interface/field-view.interface.ts';
import type { BoardViewSchema, PhoneSchema } from '@rondo/contracts';

const asPair = ([left, right]: readonly number[]): PairType => [left ?? 0, right ?? 0];

const pairToPlay = (board: typeof BoardViewSchema.Type, record: GameRecordInterface, field: FieldType): PairType => {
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
const busyTeams = (phone: typeof PhoneSchema.Type, board: typeof BoardViewSchema.Type, field: FieldType): readonly number[] => {
    if (board.rules.fieldCount < 2) {
        return [];
    }

    const record = recordOf(board, phone.pending);
    const other: FieldType = field === 1 ? 2 : 1;
    const { clock, pair } = slotOf(phone, other);
    const match = record.matches.findLast(entry => entry.field === other && !entry.isFinal);
    const hasClock = isDefined(clock.startedAt) || clock.spentMs > 0;

    return match?.teams ?? (hasClock ? (pair ?? pairToPlay(board, record, other)) : []);
};

const freePair = (board: typeof BoardViewSchema.Type, proposed: PairType, busy: readonly number[]): PairType => {
    const free = teamsOf(board).filter(team => !busy.includes(team));

    return proposed.some(team => busy.includes(team)) && free.length > 1 ? asPair(free) : proposed;
};

export const fieldView = (phone: typeof PhoneSchema.Type, board: typeof BoardViewSchema.Type, field: FieldType): FieldViewInterface => {
    const record = recordOf(board, phone.pending);
    const { clock, pair } = slotOf(phone, field);
    const { drawRule: rule, fieldCount, goalLimit } = board.rules;
    const match = record.matches.findLast(entry => entry.field === field && !entry.isFinal) ?? null;
    const busy = busyTeams(phone, board, field);
    const teams = match?.teams ?? pair ?? freePair(board, pairToPlay(board, record, field), busy);
    const score: PairType = match?.score ?? [0, 0];
    const ended: RecordedMatchInterface = match ?? { id: '', by: board.me, teams, field, goals: [], score, isFinal: true, leaves: null };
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
