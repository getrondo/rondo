import { quoted } from '@rondo/core';

import type { LocaleEnum } from '@rondo/contracts';

export const quotedTitles = (titles: readonly (string | null)[], locale: LocaleEnum): string =>
    new Intl.ListFormat(locale).format(titles.map(title => quoted(locale, title)));
