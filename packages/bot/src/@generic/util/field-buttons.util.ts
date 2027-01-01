import { countOf } from '@rondo/core';

import type { MenuButtonInterface } from '../interface/menu-button.interface.ts';
import type { LocaleEnum } from '@rondo/contracts';

export const fieldButtons = (locale: LocaleEnum, fields: number, callback: (count: number) => string): MenuButtonInterface[] =>
    [1, 2].map(count => ({
        text: `${fields === count ? '✓ ' : ''}${countOf(locale, 'field', count)}`,
        callback_data: callback(count)
    }));
