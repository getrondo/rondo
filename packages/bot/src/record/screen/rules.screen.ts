import { isDefined } from '@rnw-community/shared';
import { type GameSettingsSchema, type LocaleEnum, WinRuleEnum } from '@rondo/contracts';
import { chunks, countOf } from '@rondo/core';

import { menuText } from '../../@generic/util/menu-text.util.ts';
import { choiceButton } from '../util/choice-button.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { ruleChoice } from '../util/rule-choice.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';

export const rulesScreen = ({
    locale,
    when,
    rules,
    teamCount,
    fields,
    notice,
    kind,
    data,
    back
}: {
    readonly locale: LocaleEnum;
    readonly when: string;
    readonly rules: typeof GameSettingsSchema.Type;
    readonly teamCount: number;
    readonly fields: number;
    readonly notice: string | null;
    readonly kind: string;
    readonly data: (key: string, token?: string) => string;
    readonly back: MenuButtonInterface[];
}): ScreenInterface => {
    const row = (text: string, key: string) => [{ text, callback_data: data(key) }];
    const choice = ruleChoice.choices({ locale, rules, teamCount, kind, fields });
    if (isDefined(choice)) {
        const buttons = choice.options.map((option, index) =>
            choiceButton({ text: option.text, callback_data: data(kind, ruleChoice.tokenOf(option, index)) }, option.isChosen)
        );
        return {
            text: notice ?? `<b>${choice.title}</b>`,
            keyboard: [...chunks(buttons, choice.perRow), row(menuText(locale, 'back'), '')]
        };
    }
    const together = teamCount === 4 && fields >= 2;
    const rotate = teamCount !== 2 && !together;
    const whenAndFields = `${when} · ${countOf(locale, 'field', fields)}`;
    const setting = (key: string) => row(ruleChoice.label({ locale, rules, kind: key, teamCount, fields }), key);
    return {
        text: [
            `<b>${recordText(locale, 'rulesHeading')}</b>`,
            whenAndFields,
            ...(teamCount === 0 ? [recordText(locale, fields >= 2 ? 'fieldsHint' : 'pairHint')] : []),
            ...(fields >= 2 && teamCount > 0 && teamCount < 4 ? [recordText(locale, 'oneField')] : []),
            ...(together ? [recordText(locale, 'together')] : [])
        ].join('\n'),
        keyboard: [
            setting('l'),
            setting('m'),
            setting('g'),
            ...(rotate ? [setting('w')] : []),
            ...(rotate && rules.winRule !== WinRuleEnum.ROUND_ROBIN ? [setting('d')] : []),
            back
        ]
    };
};
