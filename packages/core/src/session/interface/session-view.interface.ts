import type { SportEnum } from '@rondo/contracts';
import type { session } from '@rondo/db';

export interface SessionViewInterface extends Readonly<
    Pick<
        typeof session.$inferSelect,
        | 'id'
        | 'communityId'
        | 'localDate'
        | 'startsAt'
        | 'endsAt'
        | 'customCapacity'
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
    readonly sport: SportEnum;
    readonly localTime: string;
    readonly endTime: string;
    readonly venueName: string | null;
    readonly venueShortName: string | null;
    readonly venueStation: string | null;
    readonly venueAddress: string | null;
    readonly venueLat: number | null;
    readonly venueLng: number | null;
    readonly venueMapUrl: string | null;
}
