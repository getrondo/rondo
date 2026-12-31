import { addDays } from '../../@generic/util/add-days.util.ts';

import { nextOn } from './next-on.util.ts';
import { patternOf } from './pattern-of.util.ts';
import { usualWeekdays } from './usual-weekdays.util.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';

const dayButtons = 6;

export const dayChoices = (games: readonly PastGameInterface[], today: string, options: { readonly today: boolean }): string[] => {
    const tomorrow = addDays(today, 1);
    const likely = usualWeekdays(patternOf(games, today), today)
        .map(weekday => nextOn(weekday, tomorrow))
        .toSorted();
    const week = Array.from({ length: 7 }, (_, offset) => addDays(tomorrow, offset));
    const days = [...likely, ...week.filter(day => !likely.includes(day))].slice(0, dayButtons);

    return options.today ? [...days, today] : days;
};
