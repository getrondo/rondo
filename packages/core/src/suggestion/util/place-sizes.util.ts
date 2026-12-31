import { heldGames } from './held-games.util.ts';
import { mostUsed } from './most-used.util.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';

export const placeSizes = (games: readonly PastGameInterface[], venueId: string | null): number[] =>
    mostUsed(
        heldGames(games).filter(game => game.venueId === venueId),
        game => game.capacityMax
    );
