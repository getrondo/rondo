import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { VenueIdType } from '@rondo/contracts';

export const venueLabel = (data: NewGameDataInterface, venueId: VenueIdType | null): string =>
    data.venues.find(entry => entry.id === venueId)?.label ?? '—';
