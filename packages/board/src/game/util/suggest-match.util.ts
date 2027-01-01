import { isDefined } from '@rnw-community/shared';

import { nextTeams } from './next-teams.util.ts';
import { openingPair } from './opening-pair.util.ts';
import { restingTeams } from './resting-teams.util.ts';

import type { GameRecordInterface } from '../interface/game-record.interface.ts';
import type { FieldType } from '../type/field.type.ts';
import type { GameRulesType } from '../type/game-rules.type.ts';
import type { NextTeamsType } from '../type/next-teams.type.ts';
import type { PairType } from '../type/pair.type.ts';
import type { RecordedMatchType } from '../type/recorded-match.type.ts';

interface Evening {
    readonly teams: readonly number[];
    readonly record: Pick<GameRecordInterface, 'matches' | 'active'>;
    readonly rules: GameRulesType;
    readonly livePair?: (field: FieldType) => PairType | null;
}

const asPair = ([left, right]: readonly number[]): PairType => [left ?? 0, right ?? 0];

const reservations = ({ record, livePair, rules }: Evening) => {
    const pairs = new Map<FieldType, PairType>();
    const fields = rules.fieldCount === 2 ? ([1, 2] as const) : ([1] as const);
    for (const field of fields) {
        const match = record.active.get(field);
        if (isDefined(match)) {
            pairs.set(field, match.teams);
        }
    }
    // A recorded start on either pitch takes precedence over a pair selected offline
    for (const field of fields) {
        const choice = livePair?.(field);
        const busy = pairs.get(field === 1 ? 2 : 1);
        if (!pairs.has(field) && isDefined(choice) && !choice.some(team => busy?.includes(team))) {
            pairs.set(field, choice);
        }
    }

    return { fields, pairs };
};

export const suggestMatch = (game: Evening, requested: FieldType) => {
    const { teams, record, rules } = game;
    const { drawRule: rule, winRule, fieldCount } = rules;
    const { fields, pairs } = reservations(game);
    const matches = record.matches.filter(entry => entry.isFinal || record.active.get(entry.field) === entry);
    const lastIndex = (field: FieldType) => matches.findLastIndex(match => match.field === field);
    const together = fieldCount === 2 && teams.length === 4;
    const count = (field: FieldType) => matches.filter(match => match.field === field && match.isFinal).length;
    const otherField = requested === 1 ? 2 : 1;
    const ahead = (field: FieldType, other: FieldType) => together && count(field) > count(other);
    const waiting = !pairs.has(requested) && ahead(requested, otherField);
    let ask: RecordedMatchType | null = null;
    let incoming: number | undefined;
    let next: NextTeamsType | null = null;

    const occupancy = (field: FieldType, other: FieldType, index: number) => {
        const reserved = pairs.get(other);
        if (fieldCount === 1 || together) {
            // Four sides switch together. The opposite pair is free by the time a live match ends.
            return { busy: pairs.has(field) ? [] : (reserved ?? []), avoid: [] };
        }
        // Keep the handover stable when another match starts. The actual reservation has priority.
        const later = matches.find((prior, position) => position > index && prior.field === other);
        const opposite = matches.filter(prior => prior.field === other)[count(field)];
        const avoid = later?.teams ?? opposite?.teams ?? [];
        const occupied = reserved ?? later?.teams ?? opposite?.teams ?? openingPair(teams, other);
        return { busy: isDefined(incoming) ? [...occupied, incoming] : occupied, avoid };
    };

    const turnAt = (field: FieldType, other: FieldType, index: number) => {
        const live = pairs.get(field);
        if (isDefined(live)) {
            const active = record.active.get(field);
            const match = active ?? { id: null, teams: live, field, score: [0, 0] as const, leaves: null };
            return { match, through: [...matches.filter(entry => entry !== active), match] };
        }
        const previous = matches[index];
        if (isDefined(previous) && !ahead(field, other)) {
            return { match: previous, through: matches.slice(0, index + 1) };
        }
        const reserved = pairs.get(other);
        const pair = previous?.teams ?? asPair(openingPair(teams, field));
        const free = teams.filter(team => !reserved?.includes(team));
        pairs.set(field, pair.some(team => reserved?.includes(team)) ? asPair(free) : pair);
        return null;
    };

    // Earlier finishes have first pick. Preview a running match only after both pitches have their teams.
    const order = (field: FieldType) => (pairs.has(field) ? matches.length : lastIndex(field));
    for (const field of fields.toSorted((a, b) => order(a) - order(b))) {
        const live = pairs.get(field);
        if (isDefined(live) && field !== requested) {
            continue;
        }
        const other = field === 1 ? 2 : 1;
        const index = lastIndex(field);
        const previous = matches[index];
        const turn = turnAt(field, other, index);
        if (!isDefined(turn)) {
            continue;
        }
        const { match, through } = turn;
        const { busy, avoid } = occupancy(field, other, index);
        const rotation = nextTeams({ teams, matches: through, match, rule, winRule, fieldCount, busy, avoid });
        if (isDefined(live)) {
            next = rotation;
            continue;
        }
        if (rotation.kind === 'ask' && isDefined(previous)) {
            if (field === requested) {
                ask = previous;
            }
            // The incoming team is known even before either side agrees to leave
            [incoming] = restingTeams(teams, through, { busy, avoid });
        }
        pairs.set(field, rotation.kind === 'pair' ? rotation.teams : match.teams);
    }
    const pair = pairs.get(requested) ?? asPair(openingPair(teams, requested));
    const busy = pairs.get(otherField) ?? [];
    const resting = restingTeams(teams, [...matches, { teams: pair, field: requested }], { busy });
    return { teams: pair, busy, ask, waiting, history: matches, resting, next };
};
