import { addDays } from '../../@generic/util/add-days.util.ts';
import { patternDays } from '../constant/pattern-days.constant.ts';

import { heldGames } from './held-games.util.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';

export const patternOf = (games: readonly PastGameInterface[], today: string): PastGameInterface[] =>
    heldGames(games).filter(game => game.localDate >= addDays(today, -patternDays) && game.localDate <= today);
