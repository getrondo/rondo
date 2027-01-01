import type { SessionIdType } from '@rondo/contracts';
export interface TeamsBaseInterface {
    readonly sessionId: SessionIdType;
    readonly version: number;
    readonly page: number;
}
