import { type GameViewInterface, chunks } from '@rondo/core';

import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { cardButton } from '../util/card-button.util.ts';
import { matchTitle } from '../util/match-title.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { scoreLabel } from '../util/score-label.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CardUserInterface } from '../interface/card-user.interface.ts';
import type { PairType } from '@rondo/board';

// With a goal limit only a few results can happen, so one tap names the whole score
export const resultCard = (
    view: GameViewInterface,
    { locale }: CardUserInterface,
    {
        teams,
        field,
        position,
        limit
    }: { readonly teams: PairType; readonly field: 1 | 2; readonly position: string; readonly limit: number }
): ScreenInterface => {
    const pair = `${teams[0]}-${teams[1]}`;
    const steps = Array.from({ length: limit + 1 }, (_step, index) => limit - index);
    const resultButton = (left: number, right: number): MenuButtonInterface => ({
        text: scoreLabel(locale, view, { teams, score: [left, right] }),
        callback_data: recordCallback.build(view.game.id, 's', pair, left, right, position)
    });
    const wins = steps.flatMap(most => steps.filter(least => least < most).map((least): PairType => [most, least]));

    return {
        text: recordText(locale, 'whichScore', {
            pair: matchTitle(locale, view, { teams, field }).title
        }),
        keyboard: [
            // Each side of the card belongs to one team
            ...wins.map(([most, least]) => [resultButton(most, least), resultButton(least, most)]),
            ...chunks(
                steps.filter(value => value < limit).map(value => resultButton(value, value)),
                2
            ),
            [cardButton(view, locale, ['back', 'j', pair, position]), cardButton(view, locale, ['otherScore', 'f', pair, position])]
        ]
    };
};
