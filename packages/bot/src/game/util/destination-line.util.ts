import { isNotEmptyArray } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram';

import { quotedTitles } from '../../@generic/util/quoted-titles.util.ts';

import { destinationTitles } from './destination-titles.util.ts';
import { postLabel } from './post-label.util.ts';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { DraftSchema, LocaleEnum } from '@rondo/contracts';

export const destinationLine = (draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface, locale: LocaleEnum): string[] => {
    const titles = destinationTitles(draft, data);
    if (!isNotEmptyArray(titles) || (data.chats.length === 1 && !postLabel(draft, data, locale).includes('…'))) {
        return [];
    }
    return [`📤 ${escapeHtml(quotedTitles(titles, locale))}`];
};
