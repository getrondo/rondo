export interface CreateSessionInputInterface {
    readonly communityId: string;
    readonly timezone: string;
    readonly localDate: string;
    readonly localTime: string;
    readonly venueId: string | null;
    readonly capacityMin?: number | undefined;
    readonly capacityMax: number | null;
    readonly fieldsPlanned?: number | null | undefined;
    readonly title: string | null;
    readonly actorPersonId: string | null;
}
