import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { labelWidth } from '../../@generic/util/label-width.util.ts';

import { fitRows } from './fit-rows.util.ts';

import type { ScreenButtonType } from '../../@generic/type/screen-button.type.ts';

export const stackRows = (rows: readonly (readonly ScreenButtonType[])[]): ScreenButtonType[][] =>
    fitRows(
        rows.flatMap(row =>
            row.every(button => labelWidth(button.text) <= buttonBudget(row.length)) ? [row] : row.map(button => [button])
        )
    );
