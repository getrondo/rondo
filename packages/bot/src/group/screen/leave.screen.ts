import { groupCallback } from '../../@generic/util/group-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { LocaleEnum } from '@rondo/contracts';

export const leaveScreen = (locale: `${LocaleEnum}`, chatId: number, text: string): ScreenInterface => ({
    text,
    keyboard: [[{ text: menuText(locale, 'groupLeave'), callback_data: groupCallback.build('l', chatId) }]]
});
