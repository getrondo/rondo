import type { FieldType } from '../type/field.type.ts';
import type { PairType } from '../type/pair.type.ts';
import type { RecordedGoalInterface } from './recorded-goal.interface.ts';
import type { MatchIdType, PersonIdType } from '@rondo/contracts';

export interface RecordedMatchInterface {
    readonly id: MatchIdType;
    readonly by: PersonIdType;
    readonly teams: PairType;
    readonly field: FieldType;
    readonly goals: readonly RecordedGoalInterface[];
    readonly score: PairType;
    // A stored score is final. Without one the goals so far are the score
    readonly isFinal: boolean;
    readonly leaves: number | null;
}
