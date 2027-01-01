import type { TeamColorIdType, ActivityIdType, VenueIdType } from '@rondo/contracts';
export interface ReferenceIdsInterface {
    readonly activityIdBySport: ReadonlyMap<string, ActivityIdType>;
    readonly venueIdByKey: ReadonlyMap<string, VenueIdType | undefined>;
    readonly colorIdByEmoji: ReadonlyMap<string, TeamColorIdType>;
}
