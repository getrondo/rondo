import type { SessionIdType, PersonIdType } from '@rondo/contracts';
export interface LineupRowInterface {
    readonly game: SessionIdType;
    readonly date: string;
    readonly team: number;
    readonly player: PersonIdType;
}
