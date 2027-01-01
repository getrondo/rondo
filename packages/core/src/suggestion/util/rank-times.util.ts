import { isNotEmptyArray } from '@rnw-community/shared';

import { heldGames } from './held-games.util.ts';
import { onWeekdayOf } from './on-weekday-of.util.ts';
import { rankBy } from './rank-by.util.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';
import type { VenueIdType } from '@rondo/contracts';

const defaultTimes = ['18:00', '18:30', '19:00', '19:30', '20:00', '20:30'];

export const rankTimes = (games: readonly PastGameInterface[], venueId: VenueIdType | null, localDate: string): string[] => {
    const held = heldGames(games).filter(game => game.localDate <= localDate);
    const onWeekday = onWeekdayOf(held, localDate);
    const times = [
        ...rankBy(
            onWeekday.filter(game => game.venueId === venueId),
            localDate,
            game => game.localTime
        ),
        ...rankBy(
            held.filter(game => game.venueId === venueId),
            localDate,
            game => game.localTime
        ),
        ...rankBy(onWeekday, localDate, game => game.localTime),
        ...rankBy(held, localDate, game => game.localTime)
    ];
    const unique = [...new Set(times)];

    return isNotEmptyArray(unique) ? unique : defaultTimes;
};
