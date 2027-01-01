import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';

// Green would read as the green team, so a check mark shows the choice
export const choiceButton = (look: { readonly text: string; readonly callback_data: string }, isChosen: boolean): MenuButtonInterface =>
    isChosen ? { ...look, text: `✓ ${look.text}` } : look;
