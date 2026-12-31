import type { SessionStatusEnum } from '@rondo/contracts';

export interface PastGame {
    readonly localDate: string;
    readonly localTime: string;
    readonly venueId: string | null;
    readonly fieldsPlanned: number | null;
    readonly capacityMin?: number | null;
    readonly capacityMax: number | null;
    readonly status: `${SessionStatusEnum}`;
    readonly chatIds?: readonly string[];
}

export interface PlannedGame {
    readonly sessionId: string;
    readonly localDate: string;
    readonly hasPoll: boolean;
}

export interface GameSize {
    readonly fields: number | null;
    readonly places: number | null;
}

export interface GamePlan extends GameSize {
    readonly localDate: string;
    readonly localTime: string;
    readonly venueId: string | null;
    readonly audience: readonly string[];
}

export type GameCandidate =
    | ({ readonly _tag: 'new' } & GamePlan)
    | { readonly _tag: 'announce'; readonly sessionId: string; readonly localDate: string; readonly audience: readonly string[] };
