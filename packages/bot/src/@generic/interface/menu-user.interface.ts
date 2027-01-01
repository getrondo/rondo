import type { CommunityIdType, LocaleEnum } from '@rondo/contracts';

export interface MenuUserInterface {
    readonly tgUserId: bigint;
    readonly chatId: number;
    readonly communityId: CommunityIdType;
    readonly locale: `${LocaleEnum}`;
    readonly now: Date;
    readonly today: string;
    readonly nowTime: string;
    readonly timezone: string;
}
