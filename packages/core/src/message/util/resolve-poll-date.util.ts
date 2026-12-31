import * as Option from 'effect/Option';

import { addDays } from '../../@generic/util/add-days.util.ts';
import { weekdayOf } from '../../@generic/util/weekday-of.util.ts';
import { statedDateConfidence } from '../constant/stated-date-confidence.constant.ts';

import { findWeekday } from './find-weekday.util.ts';
import { resolveGameDate } from './resolve-game-date.util.ts';

const weekdayDate = (text: string, postedDate: string): Option.Option<string> =>
    Option.fromNullishOr(findWeekday(text)).pipe(Option.map(weekday => addDays(postedDate, (weekday - weekdayOf(postedDate) + 7) % 7)));

const farAhead = 90;

export const resolvePollDate = (text: string, postedDate: string): { date: string; confidence: number } => {
    const resolved = resolveGameDate(text, postedDate);

    const isFarAhead = resolved.date > addDays(postedDate, farAhead) && weekdayOf(resolved.date) !== findWeekday(text);

    return resolved.date < postedDate || isFarAhead
        ? weekdayDate(text, postedDate).pipe(
              Option.map(date => ({ date, confidence: statedDateConfidence })),
              Option.getOrElse(() => resolved)
          )
        : resolved;
};
