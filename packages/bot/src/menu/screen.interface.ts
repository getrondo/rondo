import type { LocaleEnum } from '@rondo/contracts';
export interface MenuButton {
    readonly text: string;
    readonly callback_data: string;
}

interface AppButton {
    readonly text: string;
    readonly web_app: { readonly url: string };
}

export type ScreenButton = MenuButton | AppButton;

export interface Screen {
    readonly text: string;
    readonly keyboard: ScreenButton[][];
}

export interface MenuUser {
    readonly tgUserId: bigint;
    readonly chatId: number;
    readonly communityId: string;
    readonly locale: `${LocaleEnum}`;
    readonly now: Date;
    readonly today: string;
    readonly nowTime: string;
    readonly timezone: string;
}
