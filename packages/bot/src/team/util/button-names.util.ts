import { isNotEmptyArray } from '@rnw-community/shared';

import { initialsOf } from './initials-of.util.ts';

export const buttonNames = (names: readonly string[]): Map<string, string> => {
    const labels = new Map<string, string>();

    for (const name of names) {
        const short = initialsOf(name, 1);
        const clashes = names.filter(other => other !== name && initialsOf(other, 1) === short);
        labels.set(name, isNotEmptyArray(clashes) ? initialsOf(name, 4) : short);
    }

    return labels;
};
