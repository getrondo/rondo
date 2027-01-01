import { isDefined } from '@rnw-community/shared';

import { isCalendarDate } from './is-calendar-date.util.ts';

const shortMonth = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });
const months = Array.from({ length: 12 }, (_, index) => shortMonth.format(Date.UTC(2026, index, 1)).toLowerCase());
const pad = (value: number) => String(value).padStart(2, '0');

export const parseCalendarDate = (text: string, reference: string, mode: 'upcoming' | 'posted') => {
    const named = /^(\d{1,2})\s*([a-z]{3,4})$/iu.exec(text);
    const monthIndex = months.indexOf(named?.[2]?.toLowerCase() ?? '');
    const numeric = /^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{4}|\d{2}))?\.?$/u.exec(text);
    if (!isDefined(numeric) && monthIndex === -1) {
        return { _tag: 'other' } as const;
    }

    const day = Number(numeric?.[1] ?? named?.[1]);
    const month = Number(numeric?.[2] ?? monthIndex + 1);
    const explicit = numeric?.[3];
    let year = Number(reference.slice(0, 4));
    const date = () => `${year}-${pad(month)}-${pad(day)}`;
    if (isDefined(explicit)) {
        year = Number(explicit.length === 2 ? `20${explicit}` : explicit);
    } else if (mode === 'upcoming') {
        year += Number(date() < reference);
    } else {
        // A forwarded line-up may arrive just before or just after the turn of the year
        const delta = month - Number(reference.slice(5, 7));
        if (Math.abs(delta) > 6) {
            year -= Math.sign(delta);
        }
    }
    return isCalendarDate(year, month, day) ? ({ _tag: 'date', value: date() } as const) : ({ _tag: 'bad' } as const);
};
