export interface AuditEntryInterface {
    readonly communityId: string;
    readonly actorPersonId: string | null;
    readonly action: string;
    readonly entityType: string;
    readonly entityId: string;
    readonly diff?: unknown;
}
