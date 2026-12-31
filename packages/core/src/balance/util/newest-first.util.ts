import type { ColouredRowInterface } from '../interface/coloured-row.interface.ts';

export const newestFirst = (rows: readonly ColouredRowInterface[]): ColouredRowInterface[] =>
    rows.toSorted((left, right) => right.date.localeCompare(left.date) || left.game.localeCompare(right.game) || left.team - right.team);
