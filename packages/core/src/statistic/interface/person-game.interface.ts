import type { PersonPollInterface } from './person-poll.interface.ts';
import type { VoteChoiceEnum, LineupEntryIdType, SessionIdType, RecordSourceEnum, SessionStatusEnum } from '@rondo/contracts';
import type { AttendanceOutcomeEnum } from '@rondo/db';

export interface PersonGameInterface {
    readonly sessionId: SessionIdType;
    readonly localDate: string;
    readonly status: SessionStatusEnum;
    readonly polls: readonly PersonPollInterface[];
    readonly reserve: readonly PersonPollInterface[];
    readonly vote: VoteChoiceEnum.YES | VoteChoiceEnum.NO | 'unreadable' | 'none';
    readonly squad: 'named' | 'not_named' | 'not_posted';
    readonly squadEntryId: LineupEntryIdType | null;
    readonly squadMessageId: number | null;
    readonly attendance: AttendanceOutcomeEnum | null;
    readonly attendanceSource: RecordSourceEnum | null;
}
