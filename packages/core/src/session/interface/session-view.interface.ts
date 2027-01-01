import type { session } from '@rondo/db';

export interface SessionViewInterface extends Readonly<
    Pick<
        typeof session.$inferSelect,
        | 'id'
        | 'communityId'
        | 'localDate'
        | 'startsAt'
        | 'status'
        | 'venueId'
        | 'fieldsPlanned'
        | 'capacityMin'
        | 'capacityMax'
        | 'gkSlots'
        | 'title'
        | 'cancelReason'
    >
> {
    readonly sport: string;
    readonly localTime: string;
    readonly venueName: string | null;
    readonly venueShortName: string | null;
    readonly venueStation: string | null;
    readonly venueAddress: string | null;
    readonly venueLat: number | null;
    readonly venueLng: number | null;
    readonly venueMapUrl: string | null;
}
