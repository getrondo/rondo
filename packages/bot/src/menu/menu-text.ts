import { menuTextRu } from './menu-text-ru';
import { menuTextUk } from './menu-text-uk';

import type { LocaleEnum } from '@rondo/contracts';

const catalogue = { uk: menuTextUk, ru: menuTextRu } as const satisfies Record<`${LocaleEnum}`, Record<string, string>>;

export type MenuKey = keyof (typeof catalogue)['uk'];

export const isMenuKey = (value: string): value is MenuKey => Object.hasOwn(catalogue.uk, value);

export const menuText = (locale: `${LocaleEnum}`, key: MenuKey, values: Readonly<Record<string, string | number>> = {}): string =>
    catalogue[locale][key].replaceAll(/\{(\w+)\}/gu, (placeholder, name: string) => String(values[name] ?? placeholder));
