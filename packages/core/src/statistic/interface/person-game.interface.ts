import type { PersonPollInterface } from './person-poll.interface.ts';

export interface PersonGameInterface {
    readonly sessionId: string;
    readonly localDate: string;
    readonly status: string;
    readonly polls: readonly PersonPollInterface[];
    readonly reserve: readonly PersonPollInterface[];
    readonly vote: 'yes' | 'no' | 'unreadable' | 'none';
    readonly squad: 'named' | 'not_named' | 'not_posted';
    readonly squadEntryId: string | null;
    readonly squadMessageId: number | null;
    readonly attendance: string | null;
    readonly attendanceSource: string | null;
}
