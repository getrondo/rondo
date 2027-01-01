import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { quotedTitles } from '../../@generic/util/quoted-titles.util.ts';
import { buttonWidth } from '../constant/button-width.constant.ts';
import { audienceOfDraft } from '../util/audience-of-draft.util.ts';
import { destinationChoices } from '../util/destination-choices.util.ts';
import { marked } from '../util/marked.util.ts';

import type { KeyboardInputInterface } from '../interface/keyboard-input.interface.ts';
import type { RowsType } from '../type/rows.type.ts';

export const destinationRows = ({ draft, data, locale, button }: KeyboardInputInterface): RowsType => {
    const current = audienceOfDraft(draft, data).join(',');

    return destinationChoices(data).map(choice => {
        const label =
            choice.key === 'me'
                ? menuText(locale, 'onlyMe')
                : quotedTitles(
                      data.chats.filter(chat => choice.audience.includes(chat.id)).map(chat => chat.title),
                      locale
                  );

        return [button(fitLabel(marked(label, choice.audience.join(',') === current), buttonWidth), 'to', choice.key)];
    });
};
