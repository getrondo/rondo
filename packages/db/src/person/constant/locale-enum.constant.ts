import { StoredLocaleEnum } from '../enum/stored-locale.enum.ts';

import { identity } from './identity.constant.ts';

export const localeEnum = identity.enum('locale', StoredLocaleEnum);
