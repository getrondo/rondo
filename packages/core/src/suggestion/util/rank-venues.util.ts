import { addDays } from '../../@generic/util/add-days.util.ts';
import { patternDays } from '../constant/pattern-days.constant.ts';

import { heldGames } from './held-games.util.ts';
import { onWeekdayOf } from './on-weekday-of.util.ts';
import { rankBy } from './rank-by.util.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';
import type { VenueIdType } from '@rondo/contracts';

export const rankVenues = <Venue extends { readonly id: VenueIdType; readonly name: string }>(
    games: readonly PastGameInterface[],
    venues: readonly Venue[],
    localDate: string
): Venue[] => {
    const held = heldGames(games).filter(game => game.localDate <= localDate);
    const pattern = held.filter(game => game.localDate >= addDays(localDate, -patternDays));
    const ranked = [
        ...new Set([
            ...rankBy(onWeekdayOf(pattern, localDate), localDate, game => game.venueId),
            ...rankBy(held, localDate, game => game.venueId)
        ])
    ];
    const position = (id: VenueIdType) => (ranked.includes(id) ? ranked.indexOf(id) : ranked.length);

    return venues.toSorted((left, right) => position(left.id) - position(right.id) || left.name.localeCompare(right.name));
};
