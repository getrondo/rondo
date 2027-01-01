import { menuTextDe } from './menu-text-de.constant.ts';
import { menuTextEn } from './menu-text-en.constant.ts';
import { menuTextUk } from './menu-text-uk.constant.ts';

import type { LocaleEnum } from '@rondo/contracts';

export const catalogue = { uk: menuTextUk, en: menuTextEn, de: menuTextDe } as const satisfies Record<
    LocaleEnum,
    Record<keyof typeof menuTextUk, string>
>;
