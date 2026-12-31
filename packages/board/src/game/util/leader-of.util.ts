import { isDefined } from '@rnw-community/shared';

import { compareRows } from './compare-rows.util.ts';

import type { TeamRowInterface } from '../interface/team-row.interface.ts';

// Nobody leads when the first two are level on points, goal difference and goals
export const leaderOf = (rows: readonly TeamRowInterface[]): number | null => {
    const [first, second] = rows;

    return isDefined(first) && first.played > 0 && (!isDefined(second) || compareRows(first, second) < 0) ? first.team : null;
};
