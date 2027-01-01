import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { toShortId, type GameViewInterface } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { cardButton } from '../util/card-button.util.ts';
import { changeText } from '../util/change-text.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { whatChanges } from '../util/what-changes.util.ts';
import { withdrawRow } from '../util/withdraw-row.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CardUserInterface } from '../interface/card-user.interface.ts';

export const agreeCard = (view: GameViewInterface, { locale, personId }: CardUserInterface): ScreenInterface => {
    const open = view.record.waiting.find(({ by }) => by !== personId);
    const close = cardButton(view, locale, ['close', 'x']);
    if (isDefined(open)) {
        const id = toShortId(open.entryId);
        const action = open.body.kind === 'remove' ? 'remove' : 'accept';

        return {
            text: escapeHtml(changeText(locale, view, open)),
            keyboard: [[cardButton(view, locale, [action, 'y', id]), cardButton(view, locale, ['keep', 'z', id])], [close]]
        };
    }

    const own = view.record.waiting.slice(0, 10);
    const changes = own.map(({ body }) => escapeHtml(whatChanges(locale, view, body)));

    return {
        text: isNotEmptyArray(own) ? [recordText(locale, 'ownWaits'), ...changes].join('\n') : recordText(locale, 'nothingWaits'),
        keyboard: [...own.map(change => withdrawRow(view, locale, change)), [close]]
    };
};
