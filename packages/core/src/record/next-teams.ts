import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import type { Pair } from './interface/entry-body.interface';
import type { RecordedMatch } from './interface/game-record.interface';
import type { DrawRuleEnum } from '@rondo/contracts';

export type NextTeams =
    | { readonly kind: 'pair'; readonly teams: Pair }
    // The rule cannot say who leaves, so the players do
    | { readonly kind: 'ask' }
    | { readonly kind: 'play_on' };

const isDraw = ({ score }: RecordedMatch): boolean => score[0] === score[1];

const previousOf = (matches: readonly RecordedMatch[], team: number): RecordedMatch | undefined =>
    matches.findLast(({ teams }) => teams.includes(team));

// Matches in a row on this pitch, counted back from the last one
const streakOf = (matches: readonly RecordedMatch[], team: number): number => {
    const missed = matches.findLastIndex(({ teams }) => !teams.includes(team));

    return matches.length - 1 - missed;
};

const leaverOfDraw = (rule: `${DrawRuleEnum}`, earlier: readonly RecordedMatch[], match: RecordedMatch): number | null => {
    const [left, right] = match.teams;

    if (rule === 'second_draw_leaves') {
        const drew = match.teams.filter(team => {
            const previous = previousOf(earlier, team);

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

// The first two teams open the first pitch, the next two the second one
export const openingPair = (teams: readonly number[], field: number): readonly number[] => teams.slice((field - 1) * 2, field * 2);

// Teams off every pitch, the one that rested longest first
export const restingTeams = (teams: readonly number[], matches: readonly RecordedMatch[], fieldCount: number): readonly number[] => {
    const fields = Array.from({ length: fieldCount }, (_field, index) => index + 1);
    const playing = new Set(fields.flatMap(field => matches.findLast(match => match.field === field)?.teams ?? openingPair(teams, field)));
    const lastIndexOf = (team: number) => matches.findLastIndex(match => match.teams.includes(team));

    return teams.filter(team => !playing.has(team)).toSorted((left, right) => lastIndexOf(left) - lastIndexOf(right) || left - right);
};

// Four teams on two pitches never rest, so everybody meets everybody in turn
const roundRobinPair = (input: {
    readonly teams: readonly number[];
    readonly matches: readonly RecordedMatch[];
    readonly match: RecordedMatch;
    readonly fieldCount: number;
}): Pair | null => {
    const { teams, matches, match, fieldCount } = input;
    const [first, second, third, fourth] = teams;

    if (fieldCount !== 2 || teams.length !== 4 || !isDefined(first) || !isDefined(second) || !isDefined(third) || !isDefined(fourth)) {
        return null;
    }

    const rounds: readonly (readonly [Pair, Pair])[] = [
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
    readonly matches: readonly RecordedMatch[];
    readonly match: RecordedMatch;
    readonly rule: `${DrawRuleEnum}`;
    readonly fieldCount: number;
}): NextTeams => {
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
