import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { restingTeams } from './resting-teams.util.ts';

import type { RecordedMatchInterface } from '../interface/recorded-match.interface.ts';
import type { NextTeamsType } from '../type/next-teams.type.ts';
import type { PairType } from '../type/pair.type.ts';
import type { DrawRuleEnum } from '@rondo/contracts';

type RotationMatch = Pick<RecordedMatchInterface, 'teams' | 'field' | 'score' | 'leaves'> & {
    readonly id: RecordedMatchInterface['id'] | null;
};

const isDraw = ({ score }: RotationMatch): boolean => score[0] === score[1];

// Matches in a row on this pitch, counted back from the last one
const streakOf = (matches: readonly RotationMatch[], team: number): number => {
    const missed = matches.findLastIndex(({ teams }) => !teams.includes(team));

    return matches.length - 1 - missed;
};

const leaverOfDraw = (rule: `${DrawRuleEnum}`, earlier: readonly RotationMatch[], match: RotationMatch): number | null => {
    const [left, right] = match.teams;

    if (rule === 'second_draw_leaves') {
        const drew = match.teams.filter(team => {
            const previous = earlier.findLast(({ teams }) => teams.includes(team));

            return isDefined(previous) && isDraw(previous);
        });

        return drew.length === 1 ? (drew[0] ?? null) : null;
    }

    if (rule === 'longest_leaves') {
        const sameField = earlier.filter(({ field }) => field === match.field);
        const difference = streakOf(sameField, left) - streakOf(sameField, right);

        if (difference === 0) {
            return null;
        }

        return difference > 0 ? left : right;
    }

    return null;
};

// Four teams on two pitches never rest, so everybody meets everybody in turn
const roundRobinPair = (input: {
    readonly teams: readonly number[];
    readonly matches: readonly RotationMatch[];
    readonly match: RotationMatch;
    readonly fieldCount: number;
}): PairType | null => {
    const { teams, matches, match, fieldCount } = input;
    const [first, second, third, fourth] = teams;

    if (fieldCount !== 2 || teams.length !== 4 || !isDefined(first) || !isDefined(second) || !isDefined(third) || !isDefined(fourth)) {
        return null;
    }

    const rounds: readonly (readonly [PairType, PairType])[] = [
        [
            [first, second],
            [third, fourth]
        ],
        [
            [first, third],
            [second, fourth]
        ],
        [
            [first, fourth],
            [second, third]
        ]
    ];
    const played = matches.filter(({ field }) => field === match.field).length;

    return rounds[played % rounds.length]?.[match.field === 2 ? 1 : 0] ?? null;
};

export const nextTeams = (input: {
    readonly teams: readonly number[];
    readonly matches: readonly RotationMatch[];
    readonly match: RotationMatch;
    readonly rule: `${DrawRuleEnum}`;
    readonly fieldCount: number;
}): NextTeamsType => {
    const { match, matches, rule } = input;
    const [left, right] = match.teams;
    const resting = restingTeams(input.teams, matches, input.fieldCount);
    const [comes, second] = resting;
    const round = roundRobinPair(input);

    if (isDefined(round)) {
        return { kind: 'pair', teams: round };
    }

    if (isDraw(match) && rule === 'until_loss' && !isDefined(match.leaves)) {
        return { kind: 'play_on' };
    }

    if (!isNotEmptyArray(resting) || !isDefined(comes)) {
        return { kind: 'pair', teams: match.teams };
    }

    if (isDraw(match) && rule === 'both_leave' && isDefined(second)) {
        return { kind: 'pair', teams: [comes, second] };
    }

    const earlier = matches.filter(({ id }) => id !== match.id);
    const loser = match.score[0] > match.score[1] ? right : left;
    const leaves = isDraw(match) ? (match.leaves ?? leaverOfDraw(rule, earlier, match)) : loser;

    return isDefined(leaves) ? { kind: 'pair', teams: [leaves === left ? right : left, comes] } : { kind: 'ask' };
};
