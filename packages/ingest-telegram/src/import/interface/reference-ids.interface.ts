import type { SportEnum, TeamColorIdType, ActivityIdType, VenueIdType } from '@rondo/contracts';
export interface ReferenceIdsInterface {
    readonly activityIdBySport: ReadonlyMap<SportEnum, ActivityIdType>;
    readonly venueIdByKey: ReadonlyMap<string, VenueIdType | undefined>;
    readonly colorIdByEmoji: ReadonlyMap<string, TeamColorIdType>;
}
