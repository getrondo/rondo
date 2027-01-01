import type { LocaleEnum } from '@rondo/contracts';

export interface MenuUserInterface {
    readonly tgUserId: bigint;
    readonly chatId: number;
    readonly communityId: string;
    readonly locale: `${LocaleEnum}`;
    readonly now: Date;
    readonly today: string;
    readonly nowTime: string;
    readonly timezone: string;
}
