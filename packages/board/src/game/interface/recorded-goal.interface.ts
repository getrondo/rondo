import type { EntryIdType, PersonIdType } from '@rondo/contracts';
export interface RecordedGoalInterface {
    readonly id: EntryIdType;
    readonly by: PersonIdType;
    readonly side: 0 | 1;
    readonly scorerId: PersonIdType | null;
    readonly assistId: PersonIdType | null;
}
