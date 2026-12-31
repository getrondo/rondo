import { zonedToInstant } from '../../@generic/util/zoned-to-instant.util.ts';

export const instantOf = (localDate: string, localTime: string, timeZone: string): Date => {
    const [year = 0, month = 1, day = 1] = localDate.split('-').map(Number);
    const [hour = 0, minute = 0] = localTime.split(':').map(Number);

    return zonedToInstant({ year, month, day, hour, minute }, timeZone);
};
