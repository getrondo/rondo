import type { GameSettingsSchema, VenueIdType, CommunityIdType, PersonIdType } from '@rondo/contracts';
export interface CreateSessionInputInterface {
    readonly communityId: CommunityIdType;
    readonly timezone: string;
    readonly settings?: typeof GameSettingsSchema.Type | undefined;
    readonly customCapacity?: boolean | undefined;
    readonly localDate: string;
    readonly localTime: string;
    readonly venueId: VenueIdType | null;
    readonly capacityMin?: number | undefined;
    readonly capacityMax: number | null;
    readonly fieldsPlanned?: number | null | undefined;
    readonly title: string | null;
    readonly actorPersonId: PersonIdType | null;
}
