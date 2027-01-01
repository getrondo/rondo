import { isDefined } from '@rnw-community/shared';

import { countOf } from './count-of.util.ts';

import type { LocaleEnum } from '@rondo/contracts';

const weekdays: Readonly<Record<LocaleEnum, readonly string[]>> = {
    uk: ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
    ru: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
};

export const formatSessionLabel = (
    locale: LocaleEnum,
    input: {
        readonly localDate: string;
        readonly localTime: string;
        readonly venueName?: string | null;
        readonly bookedFields?: number | null;
    }
): string => {
    const [, month = '', day = ''] = input.localDate.split('-');
    const weekday = weekdays[locale][new Date(`${input.localDate}T12:00:00Z`).getUTCDay()] ?? '';
    const venue = isDefined(input.venueName) ? ` · ${input.venueName}` : '';

    const fields = isDefined(input.bookedFields) && input.bookedFields > 1 ? ` · ${countOf(locale, 'field', input.bookedFields)}` : '';
    return `${weekday} ${day}.${month} ${input.localTime}${venue}${fields}`;
};
