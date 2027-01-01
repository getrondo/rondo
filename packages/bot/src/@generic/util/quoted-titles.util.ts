import type { LocaleEnum } from '@rondo/contracts';

export const quotedTitles = (titles: readonly string[], locale: `${LocaleEnum}`): string =>
    titles.map(title => `«${title}»`).join(locale === 'uk' ? ' і ' : ' и ');
