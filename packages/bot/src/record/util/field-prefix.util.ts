import { recordText } from './record-text.util.ts';

import type { LocaleEnum } from '@rondo/contracts';
import type { GameViewInterface } from '@rondo/core';

export const fieldPrefix = (locale: LocaleEnum, view: GameViewInterface, field: 1 | 2): string =>
    view.rules.fieldCount === 2 ? `${recordText(locale, 'field', { field })} · ` : '';
