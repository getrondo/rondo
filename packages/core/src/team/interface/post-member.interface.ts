export interface PostMemberInterface {
    readonly personId: string;
    readonly name: string;
    readonly tgUserId: bigint | null;
    readonly username: string | null;
    readonly isGk: boolean;
    readonly isGuest: boolean;
    readonly hostId: string | null;
}
