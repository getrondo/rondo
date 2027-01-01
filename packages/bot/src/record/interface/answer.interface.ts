import type { RecordCardInterface } from './record-card.interface.ts';

export interface AnswerInterface {
    readonly screen?: RecordCardInterface | 'close';
    readonly toast?: string;
}
