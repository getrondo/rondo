import type { SessionIdType } from '@rondo/contracts';
export interface PlannedGameInterface {
    readonly sessionId: SessionIdType;
    readonly localDate: string;
    readonly hasPoll: boolean;
}
