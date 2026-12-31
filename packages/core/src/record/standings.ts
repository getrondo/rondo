import { isDefined } from '@rnw-community/shared';

import type { RecordedMatch } from './interface/game-record.interface';

const pointsFor = { win: 3, draw: 1, loss: 0 } as const;

export interface TeamRow {
    readonly team: number;
    readonly played: number;
    readonly points: number;
    readonly scored: number;
    readonly missed: number;
}

const resultOf = (own: number, other: number): keyof typeof pointsFor => {
    if (own === other) {
        return 'draw';
    }

    return own > other ? 'win' : 'loss';
};

const rankOf = (row: TeamRow): readonly number[] => [row.points, row.scored - row.missed, row.scored];

const compareRows = (left: TeamRow, right: TeamRow): number => {
    const rival = rankOf(right);

    return rankOf(left).reduce((order, value, index) => (order === 0 ? (rival[index] ?? 0) - value : order), 0);
};

export const standingsOf = (teams: readonly number[], matches: readonly RecordedMatch[]): readonly TeamRow[] =>
    teams
        .map(team => {
            const own = matches.flatMap(({ teams: pair, score }) => {
                const side = pair.indexOf(team);

                return side === -1 ? [] : [{ scored: score[side === 0 ? 0 : 1], missed: score[side === 0 ? 1 : 0] }];
            });

            return {
                team,
                played: own.length,
                points: own.reduce((sum, { scored, missed }) => sum + pointsFor[resultOf(scored, missed)], 0),
                scored: own.reduce((sum, { scored }) => sum + scored, 0),
                missed: own.reduce((sum, { missed }) => sum + missed, 0)
            };
        })
        .toSorted((left, right) => compareRows(left, right) || left.team - right.team);

// Nobody leads when the first two are level on points, goal difference and goals
export const leaderOf = (rows: readonly TeamRow[]): number | null => {
    const [first, second] = rows;

    return isDefined(first) && first.played > 0 && (!isDefined(second) || compareRows(first, second) < 0) ? first.team : null;
};
