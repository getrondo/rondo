import { isDefined } from '@rnw-community/shared';

import { nextTeams } from '../../game/util/next-teams.util.ts';
import { openingPair } from '../../game/util/opening-pair.util.ts';
import { restingTeams } from '../../game/util/resting-teams.util.ts';

import { recordOf } from './record-of.util.ts';
import { slotOf } from './slot-of.util.ts';
import { teamsOf } from './teams-of.util.ts';

import type { FieldType } from '../../game/type/field.type.ts';
import type { PairType } from '../../game/type/pair.type.ts';
import type { FieldViewInterface } from '../interface/field-view.interface.ts';
import type { BoardViewSchema, PhoneSchema } from '@rondo/contracts';

const asPair = ([left, right]: readonly number[]): PairType => [left ?? 0, right ?? 0];

const pairsOf = (phone: typeof PhoneSchema.Type, board: typeof BoardViewSchema.Type, record: ReturnType<typeof recordOf>) => {
    const teams = teamsOf(board);
    const { drawRule: rule, winRule, fieldCount } = board.rules;
    const { active } = record;
    const matches = record.matches.filter(match => match.isFinal || active.get(match.field) === match);
    const fields = fieldCount === 2 ? ([1, 2] as const) : ([1] as const);
    // Recorded matches take precedence over a local pair picked before the last sync
    const pairs = new Map<FieldType, PairType>();
    for (const [field, match] of active) {
        pairs.set(field, match.teams);
    }
    const lastIndex = (field: FieldType) => matches.findLastIndex(match => match.field === field);
    const together = fieldCount === 2 && teams.length === 4;
    const count = (field: FieldType) => matches.filter(match => match.field === field && match.isFinal).length;

    for (const field of fields) {
        const choice = slotOf(phone, field).pair;
        const busy = pairs.get(field === 1 ? 2 : 1);
        if (!pairs.has(field) && isDefined(choice) && !choice.some(team => busy?.includes(team))) {
            pairs.set(field, choice);
        }
    }
    for (const field of fields.toSorted((a, b) => lastIndex(a) - lastIndex(b))) {
        if (pairs.has(field)) {
            continue;
        }
        const other = field === 1 ? 2 : 1;
        const index = lastIndex(field);
        const match = matches[index];
        const reserved = pairs.get(other);
        // Replay the handover against the teams on the other pitch at that time
        const later = matches.find((prior, position) => position > index && prior.field === other);
        const busy = fieldCount === 2 && !together ? (later?.teams ?? reserved ?? openingPair(teams, other)) : [];
        let pair = asPair(openingPair(teams, field));
        if (isDefined(match)) {
            const next = nextTeams({ teams, matches: matches.slice(0, index + 1), match, rule, winRule, fieldCount, busy });
            pair = next.kind === 'pair' ? next.teams : match.teams;
            if (together && count(field) > count(other)) {
                pair = match.teams;
            }
        }
        pairs.set(field, pair.some(team => reserved?.includes(team)) ? asPair(teams.filter(team => !reserved?.includes(team))) : pair);
    }
    return { pairs, active, history: matches };
};

export const fieldView = (phone: typeof PhoneSchema.Type, board: typeof BoardViewSchema.Type, field: FieldType): FieldViewInterface => {
    const record = recordOf(board, phone.pending);
    const { clock } = slotOf(phone, field);
    const { drawRule: rule, winRule, fieldCount, goalLimit } = board.rules;
    const { pairs, active, history } = pairsOf(phone, board, record);
    const match = active.get(field) ?? null;
    const other = field === 1 ? 2 : 1;
    const busy = pairs.get(other) ?? [];
    const teams = pairs.get(field) ?? asPair(openingPair(teamsOf(board), field));
    const score: PairType = match?.score ?? [0, 0];
    const ended = match ?? { id: null, teams, field, score, leaves: null };
    const matches = [...history.filter(entry => entry !== match), ended];

    const resting = restingTeams(teamsOf(board), matches, busy);
    const next = nextTeams({ teams: teamsOf(board), matches, match: ended, rule, winRule, fieldCount, busy });
    const otherClock = slotOf(phone, other).clock;
    const competing = isDefined(otherClock.startedAt) || otherClock.spentMs > 0 || active.has(other);
    const shared = fieldCount === 2 && competing && next.kind === 'pair' && next.teams.some(team => resting.includes(team));

    return {
        field,
        match,
        teams,
        score,
        clock,
        isBegun: isDefined(match) || isDefined(clock.startedAt) || clock.spentMs > 0,
        isGoalLimit: isDefined(goalLimit) && Math.max(...score) >= goalLimit,
        next: shared ? { kind: 'shared' } : next,
        resting,
        busy
    };
};
