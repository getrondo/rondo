import type { PersonIdType } from '@rondo/contracts';
export interface HabitsInterface {
    readonly habits: ReadonlyMap<string, number>;
    readonly recent: ReadonlyMap<string, number>;
    readonly short: ReadonlyMap<PersonIdType, number>;
}
