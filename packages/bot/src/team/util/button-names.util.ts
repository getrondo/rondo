import { isNotEmptyArray } from '@rnw-community/shared';

import { initialsOf } from './initials-of.util.ts';

export const buttonNames = (names: readonly string[]) => {
    const letters = new Map<string, number>();

    for (const name of names) {
        const short = initialsOf(name, 1);
        const clashes = names.filter(other => other !== name && initialsOf(other, 1) === short);
        letters.set(name, isNotEmptyArray(clashes) ? 4 : 1);
    }

    return (name: string, prefix = '') => initialsOf(name, letters.get(name) ?? 1, prefix);
};
