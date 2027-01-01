import { isDefined } from '@rnw-community/shared';

import type { LocaleEnum } from '@rondo/contracts';
export const quoted = (locale: LocaleEnum, title: string | null) =>
    isDefined(title) ? { uk: `«${title}»`, en: `“${title}”`, de: `„${title}“` }[locale] : '❓';
