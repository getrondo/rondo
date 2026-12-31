export type SessionStatus = 'draft' | 'open' | 'full' | 'locked' | 'played' | 'cancelled' | 'moved';

export const closedStatuses = ['played', 'cancelled', 'moved'] as const satisfies readonly SessionStatus[];

export const isClosed = (status: SessionStatus): boolean => closedStatuses.some(closed => closed === status);

export type CancelReason = 'weather' | 'low_turnout' | 'venue' | 'holiday' | 'organizer' | 'other';

export interface SessionView {
    readonly id: string;
    readonly communityId: string;
    readonly sport: string;
    readonly localDate: string;
    readonly localTime: string;
    readonly startsAt: Date;
    readonly status: SessionStatus;
    readonly venueId: string | null;
    readonly venueName: string | null;
    readonly venueShortName: string | null;
    readonly venueStation: string | null;
    readonly venueAddress: string | null;
    readonly venueLat: number | null;
    readonly venueLng: number | null;
    readonly venueMapUrl: string | null;
    readonly fieldsPlanned: number | null;
    readonly capacityMin: number | null;
    readonly capacityMax: number | null;
    readonly gkSlots: number;
    readonly title: string | null;
    readonly cancelReason: CancelReason | null;
}

export interface SessionPatch {
    readonly localDate?: string | undefined;
    readonly localTime?: string | undefined;
    readonly venueId?: string | null | undefined;
    readonly capacityMin?: number | undefined;
    readonly capacityMax?: number | null | undefined;
    readonly fieldsPlanned?: number | null | undefined;
    // The limits of the game when the change was confirmed
    readonly seen?: Pick<SessionView, 'capacityMin' | 'capacityMax'> | undefined;
}

export const minimumOf = (minimum: number | null | undefined, maximum: number | null, fields: number | null | undefined) =>
    Math.min(minimum ?? 10 * Math.max(1, fields ?? 1), maximum ?? Infinity);
