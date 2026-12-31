import type { LocalDateTimeInterface } from '../interface/local-date-time.interface.ts';

const offsetMinutes = (instant: Date, timeZone: string): number => {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    }).formatToParts(instant);
    const get = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find(part => part.type === type)?.value ?? 0);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));

    return (asUtc - instant.getTime()) / 60_000;
};

export const zonedToInstant = (local: LocalDateTimeInterface, timeZone: string): Date => {
    const naive = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second ?? 0);
    const firstGuess = naive - offsetMinutes(new Date(naive), timeZone) * 60_000;

    return new Date(naive - offsetMinutes(new Date(firstGuess), timeZone) * 60_000);
};
