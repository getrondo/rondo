import { weekdayOf } from '../../@generic/util/weekday-of.util.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';

export const onWeekdayOf = (games: readonly PastGameInterface[], localDate: string) =>
    games.filter(game => weekdayOf(game.localDate) === weekdayOf(localDate));
