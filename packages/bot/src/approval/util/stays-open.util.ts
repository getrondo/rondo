import { isNotEmptyString } from '@rnw-community/shared';

import { menuText } from '../../@generic/util/menu-text.util.ts';

import type { LocaleEnum } from '@rondo/contracts';

export const staysOpen = (locale: `${LocaleEnum}`, openIn: string | null): string =>
    isNotEmptyString(openIn) ? `\n${menuText(locale, 'pollStaysOpen', { where: openIn })}` : '';
