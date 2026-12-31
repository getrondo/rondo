import type { SignupRoleEnum } from '@rondo/contracts';

export interface PriceFactInterface {
    readonly messageId: number;
    readonly localDate: string;
    readonly amountCents: number;
    readonly venueKey?: string | undefined;
    readonly appliesTo: `${SignupRoleEnum}`;
}
