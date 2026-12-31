import type { RecordedMatchInterface } from './recorded-match.interface.ts';
import type { WaitingInterface } from './waiting.interface.ts';

export interface GameRecordInterface {
    readonly winner: number | null;
    readonly totals: ReadonlyMap<string, number>;
    readonly matches: readonly RecordedMatchInterface[];
    readonly waiting: readonly WaitingInterface[];
}
