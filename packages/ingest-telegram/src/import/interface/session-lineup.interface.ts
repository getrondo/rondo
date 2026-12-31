import type { LineupFactInterface } from '@rondo/core';

export interface SessionLineupInterface {
    readonly sessionId: string;
    readonly lineup?: LineupFactInterface | undefined;
    readonly pollMessageIds: readonly number[];
}
