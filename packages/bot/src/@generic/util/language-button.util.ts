import { menuCallback } from './menu-callback.util.ts';
import { menuText } from './menu-text.util.ts';

import type { LocaleEnum } from '@rondo/contracts';

export const languageButton = (locale: LocaleEnum) => ({
    text: menuText(locale, 'language'),
    callback_data: menuCallback.build('language')
});
