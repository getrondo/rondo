import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { labelWidth } from '../../@generic/util/label-width.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { quotedTitles } from '../../@generic/util/quoted-titles.util.ts';
import { buttonWidth } from '../constant/button-width.constant.ts';

import { destinationTitles } from './destination-titles.util.ts';
import { isSelfAudience } from './is-self-audience.util.ts';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema, LocaleEnum } from '@rondo/contracts';

const fitted = (locale: LocaleEnum, key: Parameters<typeof menuText>[1], titles: readonly string[]): string => {
    const room = buttonWidth - labelWidth(menuText(locale, key, { where: '' }));

    return menuText(locale, key, { where: fitLabel(quotedTitles(titles, locale), room) });
};

export const postLabel = (draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface, locale: LocaleEnum): string => {
    if (draft.uncertain) {
        return isSelfAudience(draft, data)
            ? menuText(locale, 'retrySendMe')
            : fitted(locale, 'resendTo', destinationTitles(draft, data).slice(0, 1));
    }

    if (isSelfAudience(draft, data)) {
        return menuText(locale, 'sendMe');
    }

    const titles = destinationTitles(draft, data);

    return titles.length > 1 ? menuText(locale, 'postBoth') : fitted(locale, 'postTo', titles);
};
