import { StoredLocaleEnum } from '@rondo/db';

import type { LocaleEnum } from '@rondo/contracts';

export const storedLocale: Readonly<Record<LocaleEnum, StoredLocaleEnum>> = {
    uk: StoredLocaleEnum.UK,
    en: StoredLocaleEnum.EN,
    de: StoredLocaleEnum.DE
};
