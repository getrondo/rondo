import { LocaleEnum } from '@rondo/contracts';
import { escapeHtml } from '@rondo/telegram';

import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { groupCallback } from '../../@generic/util/group-callback.util.ts';
import { labelWidth } from '../../@generic/util/label-width.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CommunityService } from '@rondo/core';
import type * as Effect from 'effect/Effect';

type LinkedChat = Effect.Success<ReturnType<CommunityService['Service']['linkedChatsOf']>>[number];

export const groupScreen = (
    locale: LocaleEnum,
    chat: LinkedChat & { readonly groupLocale: LocaleEnum },
    header: string
): ScreenInterface => {
    const button = (text: string, op: string) => ({ text, callback_data: groupCallback.build(op, chat.chatId) });
    const name = new Intl.DisplayNames(locale, { type: 'language' }).of(chat.groupLocale) ?? chat.groupLocale;
    const language = locale === LocaleEnum.UK ? name.toLocaleLowerCase(locale) : name;
    const label = `${menuText(locale, 'groupLanguage')}: ${language}`;
    const languageLabel = labelWidth(label) <= buttonBudget(1) ? label : `${menuText(locale, 'groupLanguageShort')}: ${language}`;
    const mode = menuText(locale, chat.isPosting ? 'groupModeGroup' : 'groupModeMe');
    const message = chat.isPosting && chat.isMentioning ? `${mode} ${menuText(locale, 'groupMentionNotice')}` : mode;
    const mention = chat.isMentioning
        ? button(menuText(locale, 'groupMentionOff'), 'm:0')
        : button(menuText(locale, 'groupMentionOn'), 'm:1');

    return {
        text: [header, `👥 <b>${escapeHtml(chat.title)}</b>`, message].join('\n').trim(),
        keyboard: [
            [chat.isPosting ? button(menuText(locale, 'groupToMe'), 'p:0') : button(menuText(locale, 'groupToGroup'), 'p:1')],
            ...(chat.isPosting ? [[mention]] : []),
            [button(languageLabel, 'language')],
            [button(menuText(locale, 'groupTopic'), 't')],
            [button(menuText(locale, 'groupUnlink'), 'u')],
            [{ text: menuText(locale, 'home_'), callback_data: menuCallback.build('h') }]
        ]
    };
};
