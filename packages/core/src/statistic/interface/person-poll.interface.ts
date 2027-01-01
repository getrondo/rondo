import type { SessionIdType } from '@rondo/contracts';
export interface PersonPollInterface {
    readonly pollId: string;
    readonly source: 'imported' | 'bot';
    readonly kind: 'participation' | 'reserve' | 'other';
    readonly answers: number;
    readonly choice: string;
    readonly sessionId: SessionIdType | null;
    readonly postedOn: string;
}
