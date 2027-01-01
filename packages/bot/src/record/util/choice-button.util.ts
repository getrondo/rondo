import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { labelWidth } from '../../@generic/util/label-width.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';

// Green would read as the green team, so a check mark shows the choice
export const choiceButton = (
    look: { readonly text: string; readonly callback_data: string },
    isChosen: boolean,
    buttonsInRow = 1
): MenuButtonInterface => {
    if (!isChosen) {
        return look;
    }
    const label = `✓ ${look.text}`;
    return { ...look, text: labelWidth(label) > buttonBudget(buttonsInRow) ? `✓${look.text}` : label };
};
