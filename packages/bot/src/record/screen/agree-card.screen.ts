import { isNotEmptyArray } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram';

import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';
import { cardButton } from '../util/card-button.util.ts';
import { changeText } from '../util/change-text.util.ts';
import { currentText } from '../util/current-text.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { wantedText } from '../util/wanted-text.util.ts';
import { whatChanges } from '../util/what-changes.util.ts';
import { withdrawRow } from '../util/withdraw-row.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CardUserInterface } from '../interface/card-user.interface.ts';
import type { GameViewInterface } from '@rondo/core';

export const agreeCard = (view: GameViewInterface, { locale, personId }: CardUserInterface): ScreenInterface => {
    const own = view.record.waiting.filter(({ by }) => by === personId).slice(0, 10);
    const open = view.record.waiting.filter(({ by }) => by !== personId).slice(0, 10);
    const listed = (title: 'agreeTitle' | 'ownWaits', changes: readonly string[]): string[] =>
        isNotEmptyArray(changes) ? [[recordText(locale, title), ...changes.map(escapeHtml)].join('\n')] : [];
    const parts = [
        ...listed(
            'agreeTitle',
            open.map(change => changeText(locale, view, change))
        ),
        ...listed(
            'ownWaits',
            own.map(({ body }) => whatChanges(locale, view, body))
        )
    ];

    return {
        text: isNotEmptyArray(parts) ? parts.join('\n\n') : recordText(locale, 'nothingWaits'),
        keyboard: [
            // In the order of the line above: what counts now, then what is proposed
            ...open.map(({ entryId, body }) => [
                {
                    text: fitLabel(currentText(locale, view, body) ?? recordText(locale, 'keep'), buttonBudget(2)),
                    callback_data: recordCallback.build(view.game.id, 'z', toShortId(entryId))
                },
                {
                    text: fitLabel(wantedText(locale, view, body), buttonBudget(2)),
                    callback_data: recordCallback.build(view.game.id, 'y', toShortId(entryId))
                }
            ]),
            ...own.map(change => withdrawRow(view, locale, change)),
            [cardButton(view, locale, ['ready', 'x'])]
        ]
    };
};
