import { isDefined } from '@rnw-community/shared';
import * as Option from 'effect/Option';

import { addDays } from '../../@generic/util/add-days.util.ts';
import { isCalendarDate } from '../../@generic/util/is-calendar-date.util.ts';
import { parseCalendarDate } from '../../@generic/util/parse-calendar-date.util.ts';
import { weekdayOf } from '../../@generic/util/weekday-of.util.ts';

import { findWeekday } from './find-weekday.util.ts';

const months: readonly (readonly [number, RegExp])[] = [
    [1, /январ|січ/iu],
    [2, /феврал|лют/iu],
    [3, /март|берез/iu],
    [4, /апрел|квіт/iu],
    [5, /ма[яйе](?!\p{L})|травн/iu],
    [6, /июн|черв/iu],
    [7, /июл|лип/iu],
    [8, /август|серп/iu],
    [9, /сентябр|верес/iu],
    [10, /октябр|жовт/iu],
    [11, /ноябр|нобяр|листоп/iu],
    [12, /декабр|груд/iu]
];

const explicitDatePattern = /(\d{1,2})\s*(?:-?го\s+)?([\p{Script=Cyrillic}ʼ']+)/giu;

const toIsoDate = (month: number, day: number, postedDate: string): Option.Option<string> => {
    const postedYear = Number(postedDate.slice(0, 4));
    const postedMonth = Number(postedDate.slice(5, 7));
    const year = month < postedMonth - 6 ? postedYear + 1 : postedYear;

    return isCalendarDate(year, month, day)
        ? Option.some(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
        : Option.none();
};

const explicitDate = (text: string, postedDate: string): string | undefined =>
    text
        .matchAll(explicitDatePattern)
        .toArray()
        .flatMap(match => {
            const day = Number(match[1]);
            const month = months.find(([, regex]) => regex.test(match[2] ?? ''))?.[0];

            return isDefined(month) ? Option.toArray(toIsoDate(month, day, postedDate)) : [];
        })
        .at(0);

export const resolveGameDate = (text: string, postedDate: string): { date: string; confidence: number } => {
    const label = /(?:teams|склади):\s+\p{L}{2,3}\.?,?\s+(\d{1,2}(?:\.\d{1,2}\.?|\s+[a-z]{3,4}))\s+\d{1,2}:\d{2}/iu.exec(text);
    if (isDefined(label?.[1])) {
        const date = parseCalendarDate(label[1], postedDate, 'posted');
        if (date._tag === 'date') {
            return { date: date.value, confidence: 0.95 };
        }
    }

    const explicit = explicitDate(text, postedDate);

    if (isDefined(explicit)) {
        return { date: explicit, confidence: 0.95 };
    }

    if (/сегодня|сьогодні/iu.test(text)) {
        return { date: postedDate, confidence: 0.9 };
    }

    if (/завтра/iu.test(text)) {
        return { date: addDays(postedDate, 1), confidence: 0.9 };
    }

    const weekday = findWeekday(text);

    if (isDefined(weekday)) {
        const delta = (weekday - weekdayOf(postedDate) + 7) % 7;

        return { date: addDays(postedDate, delta), confidence: 0.8 };
    }

    return { date: postedDate, confidence: 0.4 };
};
