import type { RecordedMatchInterface } from './recorded-match.interface.ts';
import type { WaitingInterface } from './waiting.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export interface GameRecordInterface {
    readonly winner: number | null;
    readonly totals: ReadonlyMap<PersonIdType, number>;
    readonly matches: readonly RecordedMatchInterface[];
    readonly waiting: readonly WaitingInterface[];
}
