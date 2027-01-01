import { escapeHtml } from '@rondo/telegram';

import { groupCallback } from '../../@generic/util/group-callback.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { LocaleEnum } from '@rondo/contracts';
import type { CommunityService } from '@rondo/core';
import type * as Effect from 'effect/Effect';

type LinkedChat = Effect.Success<ReturnType<CommunityService['Service']['linkedChatsOf']>>[number];

export const groupScreen = (locale: `${LocaleEnum}`, chat: LinkedChat, header: string): ScreenInterface => {
    const button = (text: string, op: string) => ({ text, callback_data: groupCallback.build(op, chat.chatId) });
    const example = menuText(locale, 'groupMentionExample');
    const mention = chat.isMentioning
        ? button(menuText(locale, 'groupMentionOff'), 'm:0')
        : button(menuText(locale, 'groupMentionOn'), 'm:1');

    return {
        text: [
            header,
            `👥 <b>${escapeHtml(chat.title)}</b>`,
            menuText(locale, chat.isPosting ? 'groupModeGroup' : 'groupModeMe'),
            ...(chat.isPosting ? ['', example] : [])
        ]
            .join('\n')
            .trim(),
        keyboard: [
            [chat.isPosting ? button(menuText(locale, 'groupToMe'), 'p:0') : button(menuText(locale, 'groupToGroup'), 'p:1')],
            ...(chat.isPosting ? [[mention]] : []),
            [button(menuText(locale, 'groupTopic'), 't')],
            [button(menuText(locale, 'groupUnlink'), 'u')],
            [{ text: menuText(locale, 'home_'), callback_data: menuCallback.build('h') }]
        ]
    };
};
