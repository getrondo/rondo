import { recordCallback } from '../../@generic/util/record-callback.util.ts';

import { recordText } from './record-text.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { RecordKeyType } from '../type/record-key.type.ts';
import type { LocaleEnum } from '@rondo/contracts';
import type { GameViewInterface } from '@rondo/core';

export const cardButton = (
    view: GameViewInterface,
    locale: `${LocaleEnum}`,
    [key, ...data]: readonly [RecordKeyType, string, ...(string | number)[]]
): MenuButtonInterface => ({
    text: recordText(locale, key),
    callback_data: recordCallback.build(view.game.id, ...data)
});
