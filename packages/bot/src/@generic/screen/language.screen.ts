import { isDefined } from '@rnw-community/shared';
import { LocaleEnum } from '@rondo/contracts';

import { groupCallback } from '../util/group-callback.util.ts';
import { menuCallback } from '../util/menu-callback.util.ts';
import { menuText } from '../util/menu-text.util.ts';

import type { ScreenInterface } from '../interface/screen.interface.ts';

const names = { uk: 'Українська', en: 'English', de: 'Deutsch' } satisfies Record<LocaleEnum, string>;

export const languageScreen = (locale: LocaleEnum, group?: { readonly chatId: number; readonly locale: LocaleEnum }): ScreenInterface => ({
    text: menuText(locale, isDefined(group) ? 'groupLanguagePicker' : 'language'),
    keyboard: [
        ...Object.values(LocaleEnum).map(code => [
            {
                text: code === (group?.locale ?? locale) ? `✓ ${names[code]}` : names[code],
                callback_data: isDefined(group)
                    ? groupCallback.build(`set-language:${code}`, group.chatId)
                    : menuCallback.build('language', code)
            }
        ]),
        ...(isDefined(group) ? [[{ text: menuText(locale, 'back'), callback_data: groupCallback.build('s', group.chatId) }]] : [])
    ]
});
