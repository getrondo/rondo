import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';

export interface AnswerInterface {
    readonly screen?: ScreenInterface | 'close';
    readonly toast?: string;
}
