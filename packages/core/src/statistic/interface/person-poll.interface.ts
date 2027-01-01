import type { SessionIdType, VoteChoiceEnum } from '@rondo/contracts';
import type { ImportedPollKindEnum } from '@rondo/db';

export interface PersonPollInterface {
    readonly pollId: string;
    readonly source: 'imported' | 'bot';
    readonly kind: ImportedPollKindEnum;
    readonly answers: number;
    readonly choice: VoteChoiceEnum;
    readonly sessionId: SessionIdType | null;
    readonly postedOn: string;
}
