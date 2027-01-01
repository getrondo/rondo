import type { MenuButtonInterface } from '../interface/menu-button.interface.ts';

interface AppButton {
    readonly text: string;
    readonly web_app: { readonly url: string };
}

export type ScreenButtonType = MenuButtonInterface | AppButton;
