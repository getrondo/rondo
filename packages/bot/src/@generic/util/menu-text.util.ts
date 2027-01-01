import { catalogue } from '../constant/catalogue.constant.ts';

import type { MenuKeyType } from '../type/menu-key.type.ts';
import type { LocaleEnum } from '@rondo/contracts';

export const menuText = (locale: `${LocaleEnum}`, key: MenuKeyType, values: Readonly<Record<string, string | number>> = {}): string =>
    catalogue[locale][key].replaceAll(/\{(\w+)\}/gu, (placeholder, name: string) => String(values[name] ?? placeholder));
