import type { TierType } from '../../record/type/tier.type.ts';
import type { PersonIdType } from '@rondo/contracts';

export interface TeamMemberInterface {
    readonly personId: PersonIdType;
    readonly displayName: string;
    readonly isGuest: boolean;
    readonly hostId: PersonIdType | null;
    readonly isGk: boolean;
    readonly tgUserId: bigint | null;
    readonly username: string | null;
    readonly tier: TierType | null;
}
