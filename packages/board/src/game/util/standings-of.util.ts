import { isDefined } from '@rnw-community/shared';

import { compareRows } from './compare-rows.util.ts';
import { winnerOfMatch } from './winner-of-match.util.ts';

import type { TeamRowInterface } from '../interface/team-row.interface.ts';
import type { RecordedMatchType } from '../type/recorded-match.type.ts';

export const standingsOf = (teams: readonly number[], matches: readonly RecordedMatchType[]): readonly TeamRowInterface[] => {
    const hasAllScores = matches.every(match => isDefined(match.score));

    return teams
        .map(team => {
            const own = matches.flatMap(match => {
                const side = match.teams.indexOf(team);

                if (side === -1) {
                    return [];
                }
                const winner = winnerOfMatch(match);
                const points = winner === 0 ? 1 : Number(winner === team) * 3;
                const scored = match.score?.[side] ?? 0;
                const missed = match.score?.[1 - side] ?? 0;

                return [{ scored, missed, points }];
            });

            return {
                team,
                played: own.length,
                hasAllScores,
                points: own.reduce((sum, { points }) => sum + points, 0),
                scored: own.reduce((sum, { scored }) => sum + scored, 0),
                missed: own.reduce((sum, { missed }) => sum + missed, 0)
            };
        })
        .toSorted(compareRows);
};
