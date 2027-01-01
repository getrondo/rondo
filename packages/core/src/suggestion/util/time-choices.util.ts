import { rankTimes } from './rank-times.util.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';
import type { VenueIdType } from '@rondo/contracts';

const shiftTime = (localTime: string, minutes: number): string => {
    const [hours = 0, rest = 0] = localTime.split(':').map(Number);
    const total = (((hours * 60 + rest + minutes) % 1440) + 1440) % 1440;

    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

export const timeChoices = (
    games: readonly PastGameInterface[],
    venueId: VenueIdType | null,
    { localDate, current }: { readonly localDate: string; readonly current: string }
): string[] =>
    [
        ...new Set([...rankTimes(games, venueId, localDate).slice(0, 2), shiftTime(current, -30), current, shiftTime(current, 30)])
    ].toSorted();
