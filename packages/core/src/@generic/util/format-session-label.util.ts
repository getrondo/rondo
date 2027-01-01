import { isDefined } from '@rnw-community/shared';
import { LocaleEnum } from '@rondo/contracts';

import { countOf } from './count-of.util.ts';

export const formatSessionLabel = (
    locale: LocaleEnum,
    input: {
        readonly localDate: string;
        readonly localTime: string;
        readonly venueName?: string | null;
        readonly bookedFields?: number | null;
    }
): string => {
    const language = locale === LocaleEnum.EN ? 'en-GB' : locale;
    const instant = new Date(`${input.localDate}T12:00:00Z`);
    const value = new Intl.DateTimeFormat(language, { weekday: 'short', timeZone: 'UTC' }).format(instant).replace('.', '');
    const weekday = value.charAt(0).toUpperCase() + value.slice(1);
    const british = locale === LocaleEnum.EN;
    const date = new Intl.DateTimeFormat(language, {
        day: british ? 'numeric' : '2-digit',
        month: british ? 'short' : '2-digit',
        timeZone: 'UTC'
    }).format(instant);
    const venue = isDefined(input.venueName) ? ` · ${input.venueName}` : '';

    const fields = isDefined(input.bookedFields) && input.bookedFields > 1 ? ` · ${countOf(locale, 'field', input.bookedFields)}` : '';
    return `${weekday} ${date} ${input.localTime}${venue}${fields}`;
};
