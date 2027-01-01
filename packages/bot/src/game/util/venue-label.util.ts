import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';

export const venueLabel = (data: NewGameDataInterface, venueId: string | null): string =>
    data.venues.find(entry => entry.id === venueId)?.label ?? '—';
