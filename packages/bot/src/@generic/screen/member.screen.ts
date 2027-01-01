import { isDefined } from '@rnw-community/shared';
import { text, type SignupPreferenceService } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { buttonBudget } from '../util/button-budget.util.ts';
import { fitLabel } from '../util/fit-label.util.ts';
import { languageButton } from '../util/language-button.util.ts';
import { menuCallback } from '../util/menu-callback.util.ts';
import { menuText } from '../util/menu-text.util.ts';
import { signupCallback } from '../util/signup-callback.util.ts';
import { signupLabel } from '../util/signup-label.util.ts';

import type { LocaleEnum } from '@rondo/contracts';
import type * as Effect from 'effect/Effect';

type Choices = Effect.Success<ReturnType<SignupPreferenceService['Service']['choices']>>;

export const memberScreen = (locale: LocaleEnum, group: Choices, admin = false) => {
    const bottom = admin ? { text: menuText(locale, 'home_'), callback_data: menuCallback.build('h') } : languageButton(locale);
    if (!isDefined(group)) {
        return { text: admin ? menuText(locale, 'revoked') : text(locale, 'notAdmin'), keyboard: [[bottom]] };
    }
    const { name, communityId, switches, allowMemories, others } = group;
    const toggle = (day: number | 'memories', enabled: boolean) => [
        {
            text: `${enabled ? '✅' : '⬜'} ${day === 'memories' ? menuText(locale, day) : signupLabel(locale, day).label}`,
            callback_data: signupCallback.preference(communityId, day, enabled ? 'off' : 'on')
        }
    ];
    const rows = switches.map(({ day, enabled }) => toggle(day, enabled));
    rows.push(toggle('memories', allowMemories));
    const links = others.map(item => [
        {
            text: fitLabel(`⚽ ${menuText(locale, 'signupOther')}: ${item.name}`, buttonBudget(1)),
            callback_data: signupCallback.open(item.communityId)
        }
    ]);
    const lines = [...(admin ? [] : [menuText(locale, 'signupHello')]), `⚽ <b>${escapeHtml(name)}</b>`, menuText(locale, 'signupIntro')];
    return { text: lines.join('\n\n'), keyboard: [...rows, ...links, [bottom]] };
};
