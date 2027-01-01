import type { VenueIdType } from '@rondo/contracts';

export interface GamePlanInterface {
    readonly localDate: string;
    readonly localTime: string;
    readonly venueId: VenueIdType | null;
    readonly audience: readonly string[];
}
