import type { ActionSchema, VenueIdType } from '@rondo/contracts';

export interface SessionPatchInterface {
    readonly promotion?: (typeof ActionSchema.cases.update_session.Type)['promotion'];
    readonly duration?: number;
    readonly customCapacity?: boolean | undefined;
    readonly localDate?: string | undefined;
    readonly localTime?: string | undefined;
    readonly newVenueName?: string | undefined;
    readonly venueId?: VenueIdType | null | undefined;
    readonly capacityMin?: number | undefined;
    readonly capacityMax?: number | null | undefined;
    readonly fieldsPlanned?: number | null | undefined;
    // The limits of the game when the change was confirmed
    readonly seen?: (typeof ActionSchema.cases.update_session.Type)['seen'];
}
