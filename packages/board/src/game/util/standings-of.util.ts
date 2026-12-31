import { compareRows } from './compare-rows.util.ts';

import type { RecordedMatchInterface } from '../interface/recorded-match.interface.ts';
import type { TeamRowInterface } from '../interface/team-row.interface.ts';

const pointsFor = { win: 3, draw: 1, loss: 0 } as const;

const resultOf = (own: number, other: number): keyof typeof pointsFor => {
    if (own === other) {
        return 'draw';
    }

    return own > other ? 'win' : 'loss';
};

export const standingsOf = (teams: readonly number[], matches: readonly RecordedMatchInterface[]): readonly TeamRowInterface[] =>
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
