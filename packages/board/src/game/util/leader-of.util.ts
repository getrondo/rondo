import { isDefined } from '@rnw-community/shared';

import { compareRows } from './compare-rows.util.ts';
import { tableDecides } from './table-decides.util.ts';

import type { TeamRowInterface } from '../interface/team-row.interface.ts';

export const leaderOf = (rows: readonly TeamRowInterface[]): number | null => {
    const [first, second] = rows;

    return isDefined(first) && tableDecides(rows) && (!isDefined(second) || compareRows(first, second) < 0) ? first.team : null;
};
