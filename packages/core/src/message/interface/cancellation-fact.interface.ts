import type { CancelReasonEnum } from '@rondo/contracts';

export interface CancellationFactInterface {
    readonly messageId: number;
    readonly postedAt: Date;
    readonly localDate: string;
    readonly reason: `${CancelReasonEnum}`;
    readonly isExplicit: boolean;
    readonly title: string;
    readonly venueKey?: string | undefined;
}
