import type { FieldType } from '../../game/type/field.type.ts';
import type { NextTeamsType } from '../../game/type/next-teams.type.ts';
import type { PairType } from '../../game/type/pair.type.ts';
import type { RecordedMatchType } from '../../game/type/recorded-match.type.ts';
import type { ClockType } from '../type/clock.type.ts';

export interface FieldViewInterface {
    readonly field: FieldType;
    readonly match: RecordedMatchType | null;
    readonly final: RecordedMatchType | null;
    readonly teams: PairType;
    readonly score: PairType;
    readonly clock: ClockType;
    readonly waiting: boolean;
    readonly canChange: boolean;
    readonly pairs: readonly PairType[];
    readonly isBegun: boolean;
    readonly isGoalLimit: boolean;
    readonly next: NextTeamsType | { readonly kind: 'shared' };
    readonly resting: readonly number[];
    readonly busy: readonly number[];
}
