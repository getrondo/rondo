import { isDefined } from '@rnw-community/shared';

type ParsedTimeType = { readonly _tag: 'time'; readonly value: string } | { readonly _tag: 'bad' } | { readonly _tag: 'other' };

export const parseTime = (text: string): ParsedTimeType => {
    const match = /^(\d{1,2})(?:[\s.:]?(\d{2}))?(?:\s*(uhr|am|pm))?$/u.exec(text.trim().toLowerCase());

    if (!isDefined(match)) {
        return /^[\d\s.:]+$/u.test(text.trim()) ? { _tag: 'bad' } : { _tag: 'other' };
    }

    const [, hoursText, minutesText, period] = match;
    const hour = Number(hoursText);
    const half = period === 'am' || period === 'pm';
    if (half && (hour < 1 || hour > 12)) {
        return { _tag: 'bad' };
    }
    const hours = half ? (hour % 12) + (period === 'pm' ? 12 : 0) : hour;
    const minutes = Number(minutesText ?? '0');

    return hours <= 23 && minutes <= 59
        ? { _tag: 'time', value: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}` }
        : { _tag: 'bad' };
};
