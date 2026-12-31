import { formatSessionLabel } from '@rondo/core';

import type { LocaleEnum } from '@rondo/contracts';

export const dayLabel = (locale: `${LocaleEnum}`, localDate: string): string =>
    formatSessionLabel(locale, { localDate, localTime: '' }).trim();
