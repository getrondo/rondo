import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';

import type { ScreenButtonType } from '../../@generic/type/screen-button.type.ts';

const fitted = (button: ScreenButtonType, perRow: number): ScreenButtonType => ({
    ...button,
    text: fitLabel(button.text, buttonBudget(perRow))
});

export const fitRows = (rows: readonly (readonly ScreenButtonType[])[]): ScreenButtonType[][] =>
    rows.map(row => row.map(button => fitted(button, row.length)));
