import type { PostMemberInterface } from './post-member.interface.ts';

export interface PostTeamInterface {
    readonly colour?: string;
    readonly badge: string;
    readonly members: readonly PostMemberInterface[];
}
