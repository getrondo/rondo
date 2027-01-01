import { openingPair } from './opening-pair.util.ts';

import type { RecordedMatchInterface } from '../interface/recorded-match.interface.ts';

// Teams off every pitch, the one that rested longest first
export const restingTeams = (
    teams: readonly number[],
    matches: readonly Pick<RecordedMatchInterface, 'field' | 'teams'>[],
    fieldCount: number
): readonly number[] => {
    const fields = Array.from({ length: fieldCount }, (_field, index) => index + 1);
    const playing = new Set(fields.flatMap(field => matches.findLast(match => match.field === field)?.teams ?? openingPair(teams, field)));
    const lastIndexOf = (team: number) => matches.findLastIndex(match => match.teams.includes(team));

    return teams.filter(team => !playing.has(team)).toSorted((left, right) => lastIndexOf(left) - lastIndexOf(right) || left - right);
};
