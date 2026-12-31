import type { TierType } from '../../record/type/tier.type.ts';

export interface TeamMemberInterface {
    readonly personId: string;
    readonly displayName: string;
    readonly isGuest: boolean;
    readonly hostId: string | null;
    readonly isGk: boolean;
    readonly tgUserId: bigint | null;
    readonly username: string | null;
    readonly tier: TierType | null;
}
