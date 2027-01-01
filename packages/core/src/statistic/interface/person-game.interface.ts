import type { PersonPollInterface } from './person-poll.interface.ts';
import type { LineupEntryIdType, SessionIdType } from '@rondo/contracts';

export interface PersonGameInterface {
    readonly sessionId: SessionIdType;
    readonly localDate: string;
    readonly status: string;
    readonly polls: readonly PersonPollInterface[];
    readonly reserve: readonly PersonPollInterface[];
    readonly vote: 'yes' | 'no' | 'unreadable' | 'none';
    readonly squad: 'named' | 'not_named' | 'not_posted';
    readonly squadEntryId: LineupEntryIdType | null;
    readonly squadMessageId: number | null;
    readonly attendance: string | null;
    readonly attendanceSource: string | null;
}
