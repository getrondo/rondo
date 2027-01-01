import type { FieldType } from '../type/field.type.ts';
import type { RecordedMatchType } from '../type/recorded-match.type.ts';
import type { RecordedMatchInterface } from './recorded-match.interface.ts';
import type { WaitingInterface } from './waiting.interface.ts';
import type { MatchIdType, PersonIdType } from '@rondo/contracts';

export interface GameRecordInterface {
    readonly active: ReadonlyMap<FieldType, RecordedMatchInterface>;
    readonly winner: number | null;
    readonly totals: ReadonlyMap<PersonIdType, number>;
    readonly byId: ReadonlyMap<MatchIdType, RecordedMatchType>;
    readonly matches: readonly RecordedMatchType[];
    readonly waiting: readonly WaitingInterface[];
}
