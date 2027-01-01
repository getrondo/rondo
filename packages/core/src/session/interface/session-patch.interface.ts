import type { SessionViewInterface } from './session-view.interface.ts';
import type { VenueIdType } from '@rondo/contracts';

export interface SessionPatchInterface {
    readonly localDate?: string | undefined;
    readonly localTime?: string | undefined;
    readonly venueId?: VenueIdType | null | undefined;
    readonly capacityMin?: number | undefined;
    readonly capacityMax?: number | null | undefined;
    readonly fieldsPlanned?: number | null | undefined;
    // The limits of the game when the change was confirmed
    readonly seen?: Pick<SessionViewInterface, 'capacityMin' | 'capacityMax'> | undefined;
}
