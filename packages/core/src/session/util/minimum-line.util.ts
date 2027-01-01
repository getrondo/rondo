import { countOf } from '../../@generic/util/count-of.util.ts';
import { text } from '../../@generic/util/text.util.ts';

import { minimumOf } from './minimum-of.util.ts';

import type { SessionViewInterface } from '../interface/session-view.interface.ts';
import type { LocaleEnum } from '@rondo/contracts';

export const minimumLine = (locale: LocaleEnum, game: SessionViewInterface, icon: '🏁' | '✅' = '🏁'): string => {
    const minimum = minimumOf(game.capacityMin, game.capacityMax, game.fieldsPlanned);

    return `${icon} ${text(locale, 'playFrom')} ${countOf(locale, 'player', minimum)}`;
};
