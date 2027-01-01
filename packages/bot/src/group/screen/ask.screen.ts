import { escapeHtml } from '@rondo/telegram';

import { groupCallback } from '../../@generic/util/group-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { GroupsFileSchema, LocaleEnum } from '@rondo/contracts';

type KnownChat = (typeof GroupsFileSchema.Type)['chats'][number];

export const askScreen = (locale: `${LocaleEnum}`, { chatId, title: known, purpose }: KnownChat, title: string): ScreenInterface => ({
    text: [
        menuText(locale, 'groupAsk', {
            title: escapeHtml(title),
            purpose: menuText(locale, purpose === 'main' ? 'groupMain' : 'groupOther')
        }),
        ...(title === known ? [] : [menuText(locale, 'groupOtherTitle', { known: escapeHtml(known) })])
    ].join('\n\n'),
    keyboard: [
        [{ text: menuText(locale, 'groupYes'), callback_data: groupCallback.build('y', chatId) }],
        [{ text: menuText(locale, 'groupTopic'), callback_data: groupCallback.build('t', chatId) }],
        [{ text: menuText(locale, 'groupNo'), callback_data: groupCallback.build('n', chatId) }]
    ]
});
