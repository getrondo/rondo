import type { SessionIdType } from '@rondo/contracts';
import type { LineupFactInterface } from '@rondo/core';

export interface SessionLineupInterface {
    readonly sessionId: SessionIdType;
    readonly lineup?: LineupFactInterface | undefined;
    readonly pollMessageIds: readonly number[];
}
