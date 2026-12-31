export interface ReferenceIdsInterface {
    readonly activityIdBySport: ReadonlyMap<string, string>;
    readonly venueIdByKey: ReadonlyMap<string, string | undefined>;
    readonly colorIdByEmoji: ReadonlyMap<string, string>;
}
