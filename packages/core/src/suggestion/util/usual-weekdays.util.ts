import { weekdayOf } from '../../@generic/util/weekday-of.util.ts';

import { rankBy } from './rank-by.util.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';

const minimumDates = 2;

export const usualWeekdays = (pattern: readonly PastGameInterface[], today: string): number[] =>
    rankBy(pattern, today, game => weekdayOf(game.localDate)).filter(
        weekday => new Set(pattern.filter(game => weekdayOf(game.localDate) === weekday).map(game => game.localDate)).size >= minimumDates
    );
