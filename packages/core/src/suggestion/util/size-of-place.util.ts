import { heldGames } from './held-games.util.ts';
import { mostUsed } from './most-used.util.ts';

import type { GameSizeInterface } from '../interface/game-size.interface.ts';
import type { PastGameInterface } from '../interface/past-game.interface.ts';
import type { VenueIdType } from '@rondo/contracts';

export const sizeOfPlace = (games: readonly PastGameInterface[], venueId: VenueIdType | null): GameSizeInterface => {
    const atPlace = heldGames(games).filter(game => game.venueId === venueId);

    return {
        fields: mostUsed(atPlace, game => game.fieldsPlanned)[0] ?? null,
        places: mostUsed(atPlace, game => game.capacityMax)[0] ?? null
    };
};
