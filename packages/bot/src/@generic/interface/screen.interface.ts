import type { ScreenButtonType } from '../type/screen-button.type.ts';

export interface ScreenInterface {
    readonly text: string;
    readonly keyboard: ScreenButtonType[][];
}
