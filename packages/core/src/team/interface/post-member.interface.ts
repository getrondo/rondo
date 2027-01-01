import type { PersonIdType } from '@rondo/contracts';
export interface PostMemberInterface {
    readonly personId: PersonIdType;
    readonly name: string;
    readonly tgUserId: bigint | null;
    readonly username: string | null;
    readonly isGk: boolean;
    readonly isGuest: boolean;
    readonly hostId: PersonIdType | null;
}
