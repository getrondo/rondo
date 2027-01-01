import { menuTextRu } from './menu-text-ru.constant.ts';
import { menuTextUk } from './menu-text-uk.constant.ts';

import type { LocaleEnum } from '@rondo/contracts';

export const catalogue = { uk: menuTextUk, ru: menuTextRu } as const satisfies Record<`${LocaleEnum}`, Record<string, string>>;
