import { isDefined } from '@rnw-community/shared';
import { DrawRuleEnum, WinRuleEnum } from '@rondo/contracts';

import { restingTeams } from './resting-teams.util.ts';
import { winnerOfMatch } from './winner-of-match.util.ts';

import type { RecordedMatchInterface } from '../interface/recorded-match.interface.ts';
import type { NextTeamsType } from '../type/next-teams.type.ts';
import type { PairType } from '../type/pair.type.ts';

type RotationMatch = Parameters<typeof winnerOfMatch>[0] &
    Pick<RecordedMatchInterface, 'field' | 'leaves'> & {
        readonly id: RecordedMatchInterface['id'] | null;
    };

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

            return isDefined(previous) && winnerOfMatch(previous) === 0;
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
    readonly busy: readonly number[];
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

    const round = rounds[played % rounds.length]?.[match.field === 2 ? 1 : 0] ?? null;
    const [left, right] = teams.filter(team => !input.busy.includes(team));
    return round?.some(team => input.busy.includes(team)) && isDefined(left) && isDefined(right) ? [left, right] : round;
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

const atLimit = (winRule: WinRuleEnum, matches: readonly RotationMatch[], match: RotationMatch) => {
    const winner = winnerOfMatch(match);
    if (winRule === WinRuleEnum.WINNER_STAYS || winner === 0) {
        return false;
    }
    const limit = winRule === WinRuleEnum.TWO_IN_A_ROW ? 2 : 3;
    const run = matches.filter(prior => prior.field === match.field).slice(-limit);
    return run.length === limit && run.every(prior => winnerOfMatch(prior) === winner);
};

export const nextTeams = (input: {
    readonly winRule?: WinRuleEnum;
    readonly busy: readonly number[];
    readonly avoid?: readonly number[];
    readonly teams: readonly number[];
    readonly matches: readonly RotationMatch[];
    readonly match: RotationMatch;
    readonly rule: DrawRuleEnum;
    readonly fieldCount: number;
}): NextTeamsType => {
    const { match, matches, rule, winRule = WinRuleEnum.WINNER_STAYS } = input;
    const [left, right] = match.teams;
    const { busy, avoid = [] } = input;
    const free = (team: number) => !busy.includes(team);
    const resting = restingTeams(input.teams, matches, input);
    const [comes, second] = resting;
    const round = roundRobinPair(input);

    if (isDefined(round)) {
        return { kind: 'pair', teams: round };
    }

    if (winRule === WinRuleEnum.ROUND_ROBIN) {
        const available = [...resting, ...match.teams.filter(free)];
        const separate = available.filter(team => !avoid.includes(team));
        return { kind: 'pair', teams: leastPlayed(matches, separate.length >= 2 ? separate : available, match.teams) };
    }
    const winner = winnerOfMatch(match);
    const atCap = atLimit(winRule, matches, match);
    if (isDefined(second) && isDefined(comes) && (atCap || (winner === 0 && rule === DrawRuleEnum.BOTH_LEAVE))) {
        return { kind: 'pair', teams: [comes, second] };
    }
    if (!match.teams.every(free)) {
        // A manual selection on the other pitch can take a side that would normally stay
        const [first, other] = [...match.teams.filter(free), ...resting];
        if (isDefined(first) && isDefined(other)) {
            return { kind: 'pair', teams: [first, other] };
        }
    }
    const loser = winner === left ? right : left;
    if (winner === 0 && rule === DrawRuleEnum.UNTIL_LOSS && !isDefined(match.leaves)) {
        return { kind: 'play_on' };
    }
    if (!isDefined(comes)) {
        return { kind: 'pair', teams: match.teams };
    }

    if (atCap) {
        return { kind: 'pair', teams: [loser, comes] };
    }

    const earlier = matches.filter(({ id }) => id !== match.id);
    const leaves = winner === 0 ? (match.leaves ?? leaverOfDraw(rule, earlier, match)) : loser;

    return isDefined(leaves) ? { kind: 'pair', teams: [leaves === left ? right : left, comes] } : { kind: 'ask' };
};
