import type { PriceAppliesToEnum } from '@rondo/db';

export interface PriceFactInterface {
    readonly messageId: number;
    readonly localDate: string;
    readonly amountCents: number;
    readonly venueKey?: string | undefined;
    readonly appliesTo: PriceAppliesToEnum.FIELD | PriceAppliesToEnum.GK;
}
