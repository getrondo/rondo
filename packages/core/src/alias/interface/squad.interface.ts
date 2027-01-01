import type { SessionIdType, PersonIdType } from '@rondo/contracts';
export interface SquadInterface {
    readonly sessionId: SessionIdType;
    readonly date: string;
    readonly yes: ReadonlySet<PersonIdType> | null;
}
