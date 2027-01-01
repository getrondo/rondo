import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { DrawRuleEnum, WinRuleEnum } from '@rondo/contracts';

import { restingTeams } from './resting-teams.util.ts';

import type { RecordedMatchInterface } from '../interface/recorded-match.interface.ts';
import type { NextTeamsType } from '../type/next-teams.type.ts';
import type { PairType } from '../type/pair.type.ts';

type RotationMatch = Pick<RecordedMatchInterface, 'teams' | 'field' | 'score' | 'leaves'> & {
    readonly id: RecordedMatchInterface['id'] | null;
};

const isDraw = ({ score }: RotationMatch): boolean => score[0] === score[1];

// Matches in a row on this pitch, counted back from the last one
const streakOf = (matches: readonly RotationMatch[], team: number): number => {
    const missed = matches.findLastIndex(({ teams }) => !teams.includes(team));

    return matches.length - 1 - missed;
};

const leaverOfDraw = (rule: DrawRuleEnum, earlier: readonly RotationMatch[], match: RotationMatch): number | null => {
    const [left, right] = match.teams;

    if (rule === DrawRuleEnum.SECOND_DRAW_LEAVES) {
        const drew = match.teams.filter(team => {
            const previous = earlier.findLast(({ teams }) => teams.includes(team));

            return isDefined(previous) && isDraw(previous);
        });

        return drew.length === 1 ? (drew[0] ?? null) : null;
    }

    if (rule === DrawRuleEnum.LONGEST_LEAVES) {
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

// The queue is oldest first. Among pairs with the same number of meetings that order breaks ties
const leastPlayed = (matches: readonly RotationMatch[], free: readonly number[], current: PairType): PairType => {
    let fewest = Infinity;
    let pair = current;
    for (const [index, left] of free.entries()) {
        for (const right of free.slice(index + 1)) {
            const met = matches.filter(({ teams }) => teams.includes(left) && teams.includes(right)).length;
            if (met < fewest) {
                pair = [left, right];
                fewest = met;
            }
        }
    }
    return pair;
};

const won = ({ score, teams }: RotationMatch, team: number) => score[0] !== score[1] && teams[score[0] > score[1] ? 0 : 1] === team;

const atLimit = (winRule: WinRuleEnum, matches: readonly RotationMatch[], match: RotationMatch) => {
    if (winRule === WinRuleEnum.WINNER_STAYS || isDraw(match)) {
        return false;
    }
    const winner = match.teams[match.score[0] > match.score[1] ? 0 : 1];
    const limit = winRule === WinRuleEnum.TWO_IN_A_ROW ? 2 : 3;
    const run = matches.filter(prior => prior.field === match.field).slice(-limit);
    return run.length === limit && run.every(prior => won(prior, winner));
};

export const nextTeams = (input: {
    readonly winRule?: WinRuleEnum;
    readonly busy: readonly number[];
    readonly teams: readonly number[];
    readonly matches: readonly RotationMatch[];
    readonly match: RotationMatch;
    readonly rule: DrawRuleEnum;
    readonly fieldCount: number;
}): NextTeamsType => {
    const { match, matches, rule, winRule = WinRuleEnum.WINNER_STAYS } = input;
    const [left, right] = match.teams;
    const resting = restingTeams(input.teams, matches, input.busy);
    const [comes, second] = resting;
    const round = roundRobinPair(input);

    if (isDefined(round)) {
        return { kind: 'pair', teams: round };
    }

    if (winRule === WinRuleEnum.ROUND_ROBIN) {
        return { kind: 'pair', teams: leastPlayed(matches, [...resting, left, right], match.teams) };
    }
    if (isDraw(match) && rule === DrawRuleEnum.UNTIL_LOSS && !isDefined(match.leaves)) {
        return { kind: 'play_on' };
    }
    if (!isNotEmptyArray(resting) || !isDefined(comes)) {
        return { kind: 'pair', teams: match.teams };
    }

    if (atLimit(winRule, matches, match)) {
        return { kind: 'pair', teams: isDefined(second) ? [comes, second] : [match.score[0] > match.score[1] ? right : left, comes] };
    }

    if (isDraw(match) && rule === DrawRuleEnum.BOTH_LEAVE && isDefined(second)) {
        return { kind: 'pair', teams: [comes, second] };
    }

    const earlier = matches.filter(({ id }) => id !== match.id);
    const loser = match.score[0] > match.score[1] ? right : left;
    const leaves = isDraw(match) ? (match.leaves ?? leaverOfDraw(rule, earlier, match)) : loser;

    return isDefined(leaves) ? { kind: 'pair', teams: [leaves === left ? right : left, comes] } : { kind: 'ask' };
};
