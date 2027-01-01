import type { PersonIdType } from '@rondo/contracts';
export interface PromotedPlayerInterface {
    readonly personId: PersonIdType;
    readonly displayName: string;
    readonly tgUserId: bigint | null;
}
