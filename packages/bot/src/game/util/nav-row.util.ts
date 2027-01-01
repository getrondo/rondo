import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { LocaleEnum } from '@rondo/contracts';

export const navRow = (locale: LocaleEnum, back: string, label: 'back' | 'allGames' = 'back'): MenuButtonInterface[] => [
    { text: menuText(locale, label), callback_data: back },
    { text: menuText(locale, 'home_'), callback_data: menuCallback.build('h') }
];
