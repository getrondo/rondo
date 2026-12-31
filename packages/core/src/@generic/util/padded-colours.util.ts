import { isDefined } from '@rnw-community/shared';

import { badges } from '../constant/badges.constant.ts';

import { badgeOfColour } from './badge-of-colour.util.ts';

export const paddedColours = (colours: readonly string[], count: number): string[] => {
    const valid = colours.slice(0, count).map(colour => (isDefined(badgeOfColour(colour)) ? colour : null));
    const spare = badges.map(entry => entry.colour).filter(colour => !valid.includes(colour));

    return Array.from({ length: count }, (_team, index) => {
        const kept = valid[index];

        if (isDefined(kept) && valid.indexOf(kept) === index) {
            return kept;
        }

        return spare.shift() ?? '';
    });
};
