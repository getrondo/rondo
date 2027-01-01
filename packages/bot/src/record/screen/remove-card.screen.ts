import { newestFirst } from '@rondo/board';
import { type GameViewInterface, chunks } from '@rondo/core';

import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';
import { cardButton } from '../util/card-button.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { scoreLabel } from '../util/score-label.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CardUserInterface } from '../interface/card-user.interface.ts';

// Telegram takes a hundred buttons, and two pitches fill a long evening
const matchesRemovable = 60;

export const removeCard = (view: GameViewInterface, { locale }: CardUserInterface): ScreenInterface => ({
    text: recordText(locale, 'whichRemove'),
    keyboard: [
        ...chunks(
            newestFirst(view.record.matches.map((match, index) => ({ match, number: index + 1 })))
                .slice(0, matchesRemovable)
                .map(({ match, number }) => ({
                    text: `${number}. ${scoreLabel(view, match)}`,
                    callback_data: recordCallback.build(view.game.id, 'e', toShortId(match.id))
                })),
            2
        ),
        [cardButton(view, locale, ['back', 'a'])]
    ]
});
