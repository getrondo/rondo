import { isDefined } from '@rnw-community/shared';

import { heldGames } from './held-games.util.ts';
import { mostUsed } from './most-used.util.ts';
import { onWeekdayOf } from './on-weekday-of.util.ts';

import type { GameSizeInterface } from '../interface/game-size.interface.ts';
import type { PastGameInterface } from '../interface/past-game.interface.ts';
import type { VenueIdType } from '@rondo/contracts';

export const sizeAt = (games: readonly PastGameInterface[], venueId: VenueIdType | null, localDate: string): GameSizeInterface => {
    const held = heldGames(games);
    const scopes = [held.filter(game => game.venueId === venueId), onWeekdayOf(held, localDate), held];
    const pick = (valueOf: (game: PastGameInterface) => number | null) =>
        scopes.map(scope => mostUsed(scope, valueOf)[0]).find(value => isDefined(value)) ?? null;

    return { fields: pick(game => game.fieldsPlanned), places: pick(game => game.capacityMax) };
};
