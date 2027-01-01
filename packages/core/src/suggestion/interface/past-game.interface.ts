import type { VenueIdType, SessionStatusEnum } from '@rondo/contracts';

export interface PastGameInterface {
    readonly localDate: string;
    readonly localTime: string;
    readonly venueId: VenueIdType | null;
    readonly fieldsPlanned: number | null;
    readonly capacityMin?: number | null;
    readonly capacityMax: number | null;
    readonly status: `${SessionStatusEnum}`;
    readonly chatIds?: readonly string[];
}
