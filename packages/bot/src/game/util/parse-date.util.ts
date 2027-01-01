import { isDefined } from '@rnw-community/shared';
import { addDays, parseCalendarDate, weekdayOf } from '@rondo/core';

const normalized = (text: string) =>
    text
        .trim()
        .toLowerCase()
        .replaceAll(/[ʼ’]/gu, "'")
        .replace(/\.$/u, '');
const weekdays = new Map<string, number>();
for (const language of ['uk', 'en-GB', 'de', 'ru']) {
    for (const weekday of ['long', 'short'] as const) {
        const format = new Intl.DateTimeFormat(language, { weekday, timeZone: 'UTC' });
        for (let day = 0; day < 7; day += 1) {
            weekdays.set(normalized(format.format(Date.UTC(2023, 0, 1 + day))), day);
        }
    }
}

type ParsedDateType =
    | { readonly _tag: 'date'; readonly value: string }
    | { readonly _tag: 'past' }
    | { readonly _tag: 'bad' }
    | { readonly _tag: 'other' };

const prefixes: Readonly<Record<string, number>> = {
    пн: 1,
    по: 1,
    вт: 2,
    ср: 3,
    чт: 4,
    че: 4,
    пт: 5,
    пя: 5,
    "п'": 5,
    сб: 6,
    су: 6,
    вс: 0,
    во: 0,
    нд: 0,
    не: 0
};

export const parseDate = (text: string, today: string): ParsedDateType => {
    const word = normalized(text);
    if (['today', 'сьогодні', 'heute'].includes(word)) {
        return { _tag: 'date', value: today };
    }
    const tomorrow = addDays(today, 1);
    if (['tomorrow', 'завтра', 'morgen'].includes(word)) {
        return { _tag: 'date', value: tomorrow };
    }
    const prefix = /^[\p{Script=Cyrillic}']{2,12}$/u.test(word) ? prefixes[word.slice(0, 2)] : null;
    const weekday = weekdays.get(word) ?? prefix;
    if (isDefined(weekday)) {
        return { _tag: 'date', value: addDays(tomorrow, (weekday - weekdayOf(tomorrow) + 7) % 7) };
    }
    const date = parseCalendarDate(word, today, 'upcoming');
    if (date._tag === 'other' && /^[\d\s./-]+$/u.test(word)) {
        return { _tag: 'bad' };
    }
    return date._tag === 'date' && date.value < today ? { _tag: 'past' } : date;
};
