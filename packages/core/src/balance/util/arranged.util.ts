import { badges } from '../../@generic/constant/badges.constant.ts';

import type { ColourContextInterface } from '../interface/colour-context.interface.ts';
import type { ProposalInterface } from '../interface/proposal.interface.ts';

const homeFit = 2;

const permutations = (items: readonly number[], taken: readonly number[] = []): (readonly number[])[] =>
    taken.length === items.length
        ? [taken]
        : items.filter(item => !taken.includes(item)).flatMap(item => permutations(items, [...taken, item]));

export const arranged = (
    teams: ProposalInterface['teams'],
    { colours, affinities }: ColourContextInterface
): ProposalInterface['teams'] => {
    const fit = teams.map(members =>
        colours.map(colour =>
            members.reduce((sum, id) => {
                const affinity = affinities.get(id);

                return sum + (affinity?.shares.get(colour) ?? 0) * (affinity?.home === colour ? homeFit : 1);
            }, 0)
        )
    );
    let best: readonly number[] = teams.map((_members, team) => team);
    let bestFit = -Infinity;

    // At most six teams have a badge of their own, so 720 orders
    for (const candidate of teams.length <= badges.length ? permutations(best) : []) {
        const total = candidate.reduce((sum, team, colour) => sum + (fit[team]?.[colour] ?? 0), 0);

        if (total > bestFit + 1e-9) {
            best = candidate;
            bestFit = total;
        }
    }

    return best.map(team => teams[team] ?? []);
};
