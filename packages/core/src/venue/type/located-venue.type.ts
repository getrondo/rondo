import type { VenueDetailsSchema } from '@rondo/contracts';

export type LocatedVenueType = typeof VenueDetailsSchema.Type & {
    readonly lat?: number | null | undefined;
    readonly lng?: number | null | undefined;
    readonly mapUrl?: string | null | undefined;
};
