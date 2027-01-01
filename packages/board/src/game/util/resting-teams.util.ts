import type { RecordedMatchInterface } from '../interface/recorded-match.interface.ts';

// Teams off every pitch, the one that rested longest first
export const restingTeams = (
    teams: readonly number[],
    matches: readonly Pick<RecordedMatchInterface, 'field' | 'teams'>[],
    { busy, avoid = [] }: { readonly busy: readonly number[]; readonly avoid?: readonly number[] }
): readonly number[] => {
    const playing = new Set([...busy, ...(matches.at(-1)?.teams ?? [])]);
    const lastIndexOf = (team: number) => matches.findLastIndex(match => match.teams.includes(team));

    return teams
        .filter(team => !playing.has(team))
        .toSorted(
            (left, right) =>
                Number(avoid.includes(left)) - Number(avoid.includes(right)) || lastIndexOf(left) - lastIndexOf(right) || left - right
        );
};
