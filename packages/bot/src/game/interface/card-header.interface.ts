import type { RetryTargetType } from '../type/retry-target.type.ts';

export interface CardHeaderInterface {
    readonly text: string;
    readonly pollChanged?: boolean;
    readonly saysPoll: boolean;
    readonly retry?: RetryTargetType;
}
