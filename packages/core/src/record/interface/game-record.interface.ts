import type { Field, Pair } from './entry-body.interface';
import type { EntryBodySchema } from '@rondo/contracts';

export interface RecordedGoal {
    readonly id: string;
    readonly by: string;
    readonly side: 0 | 1;
    readonly scorerId: string | null;
    readonly assistId: string | null;
}

export interface RecordedMatch {
    readonly id: string;
    readonly by: string;
    readonly teams: Pair;
    readonly field: Field;
    readonly goals: readonly RecordedGoal[];
    readonly score: Pair;
    // A stored score is final. Without one the goals so far are the score
    readonly isFinal: boolean;
    readonly leaves: number | null;
}

export interface Waiting {
    readonly entryId: string;
    readonly by: string;
    readonly body: typeof EntryBodySchema.Type;
}

export interface GameRecord {
    readonly winner: number | null;
    readonly totals: ReadonlyMap<string, number>;
    readonly matches: readonly RecordedMatch[];
    readonly waiting: readonly Waiting[];
}
