import { isNotEmptyArray, isDefined, isNotEmptyString } from '@rnw-community/shared';
import { parseCalendarDate, weekdayOf } from '@rondo/core';

import { parseDate } from './parse-date.util.ts';
import { parseTime } from './parse-time.util.ts';

import type { PreviewInputInterface } from '../interface/preview-input.interface.ts';

const placeWord = /^(?:місць|місця|місце|мест|места|место|spots?|places?|platz|plätze)$/u;
interface Invalid {
    readonly notice: 'badDate' | 'badTime' | 'badPlaces' | 'pastDate';
}

const readWord = (word: string, today: string, hasCalendarDate: boolean) => {
    const date = parseDate(word, today);
    // Keep an ambiguous dotted pair as a date until an explicit date is already present
    const dottedTime = /^(?:[01]?\d|2[0-3])\.\d{2}$/u.test(word) && (hasCalendarDate || date._tag === 'bad');
    if (!dottedTime && !/:|\d(?:uhr|am|pm)$|^\d{3,4}$/u.test(word)) {
        return date;
    }
    const time = parseTime(word);
    return time._tag === 'time' ? time : ({ _tag: 'badTime' } as const);
};

export const parsePreview = (text: string, today: string): PreviewInputInterface | Invalid | null => {
    const words = text
        .trim()
        .toLowerCase()
        .replaceAll(/(^|[\s,])(\d{1,2})\s+(\d{2})(?=$|[\s,])/gu, '$1$2:$3')
        .replaceAll(/(\d)\s+(uhr|pm|am)(?=$|[\s,])/gu, '$1$2')
        .replaceAll(/\b\d{1,2}\s+[a-z]{3,4}\b/gu, phrase =>
            parseCalendarDate(phrase, today, 'upcoming')._tag === 'other' ? phrase : phrase.replace(/\s+/u, '')
        )
        .split(/[\s,]+/u)
        .filter(word => isNotEmptyString(word));
    let namedDate: string | undefined;
    let places: number | undefined;
    let localDate: string | undefined;
    let localTime: string | undefined;
    for (const [index, word] of words.entries()) {
        if (placeWord.test(word) && /^\d{1,2}$/u.test(words[index - 1] ?? '')) {
            continue;
        }
        if (/^\d{1,2}$/u.test(word)) {
            if (isDefined(places)) {
                return { notice: 'badPlaces' };
            }
            places = Number(word);
            continue;
        }
        const token = readWord(word, today, isDefined(localDate));
        if (token._tag === 'other') {
            return null;
        }
        if (token._tag === 'past') {
            return { notice: 'pastDate' };
        }
        if (token._tag === 'badTime' || (token._tag === 'time' && isDefined(localTime))) {
            return { notice: 'badTime' };
        }
        if (token._tag === 'time') {
            localTime = token.value;
            continue;
        }
        const named = /^\p{L}/u.test(word);
        if (token._tag === 'bad' || isDefined(named ? namedDate : localDate)) {
            return { notice: 'badDate' };
        }
        if (named) {
            namedDate = token.value;
        } else {
            localDate = token.value;
        }
    }
    if (isDefined(namedDate) && isDefined(localDate) && weekdayOf(namedDate) !== weekdayOf(localDate)) {
        return { notice: 'badDate' };
    }
    localDate ??= namedDate;
    return isNotEmptyArray(words)
        ? {
              ...(isDefined(places) ? { places } : {}),
              ...(isDefined(localDate) ? { date: localDate } : {}),
              ...(isDefined(localTime) ? { time: localTime } : {})
          }
        : null;
};
