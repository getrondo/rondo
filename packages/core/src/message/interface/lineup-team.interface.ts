import type { LineupMemberInterface } from './lineup-member.interface.ts';

export interface LineupTeamInterface {
    readonly ordinal: number;
    readonly emoji: string;
    readonly members: readonly LineupMemberInterface[];
}
