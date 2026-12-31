import type { CancelReasonEnum, SessionStatusEnum } from '@rondo/contracts';

export interface SessionViewInterface {
    readonly id: string;
    readonly communityId: string;
    readonly sport: string;
    readonly localDate: string;
    readonly localTime: string;
    readonly startsAt: Date;
    readonly status: `${SessionStatusEnum}`;
    readonly venueId: string | null;
    readonly venueName: string | null;
    readonly venueShortName: string | null;
    readonly venueStation: string | null;
    readonly venueAddress: string | null;
    readonly venueLat: number | null;
    readonly venueLng: number | null;
    readonly venueMapUrl: string | null;
    readonly fieldsPlanned: number | null;
    readonly capacityMin: number | null;
    readonly capacityMax: number | null;
    readonly gkSlots: number;
    readonly title: string | null;
    readonly cancelReason: `${CancelReasonEnum}` | null;
}
