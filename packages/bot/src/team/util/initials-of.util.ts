import { isDefined } from '@rnw-community/shared';

import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { labelWidth } from '../../@generic/util/label-width.util.ts';

const guestNumber = /^(?<host>.+) (?<number>\+\d+)$/u;

export const initialsOf = (name: string, letters: number, prefix = ''): string => {
    const guest = guestNumber.exec(name)?.groups;
    const [first = '', second] = (guest?.host ?? name).split(/\s+/u);
    const surname = isDefined(second) ? ` ${second.slice(0, letters)}.` : '';
    const suffix = isDefined(guest) ? `${surname} ${guest.number}` : surname;
    return `${prefix}${fitLabel(first, buttonBudget(2) - labelWidth(prefix + suffix))}${suffix}`;
};
