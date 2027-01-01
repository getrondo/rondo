import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';

import { recordText } from './record-text.util.ts';
import { wantedText } from './wanted-text.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { WaitingInterface } from '@rondo/board';
import type { LocaleEnum } from '@rondo/contracts';
import type { GameViewInterface } from '@rondo/core';

export const withdrawRow = (
    view: GameViewInterface,
    locale: `${LocaleEnum}`,
    { entryId, body }: WaitingInterface
): MenuButtonInterface[] => [
    {
        text: fitLabel(recordText(locale, 'withdraw', { change: wantedText(locale, view, body) }), buttonBudget(1)),
        callback_data: recordCallback.build(view.game.id, 'z', toShortId(entryId))
    }
];
