import { isNotEmptyArray } from '@rnw-community/shared';
import { type GameViewInterface, chunks } from '@rondo/core';

import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { badgeOf } from '../util/badge-of.util.ts';
import { cardButton } from '../util/card-button.util.ts';
import { fieldPrefix } from '../util/field-prefix.util.ts';
import { matchTurn } from '../util/match-turn.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { teamLabel } from '../util/team-label.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CardUserInterface } from '../interface/card-user.interface.ts';
import type { PairType, RecordedMatchInterface } from '@rondo/board';

// Telegram gives no client width. Leave room for enlarged text on a full row.
const pairLabelLimit = 28;

export const pairsCard = (
    view: GameViewInterface,
    { locale }: CardUserInterface,
    field: RecordedMatchInterface['field']
): ScreenInterface => {
    const { position } = matchTurn(view, field);
    const ordinals = view.teams.map(({ ordinal }) => ordinal);
    const pairs = ordinals.flatMap((left, index) => ordinals.slice(index + 1).map((right): PairType => [left, right]));

    const label = ([left, right]: PairType) => `${teamLabel(locale, view, left)} – ${teamLabel(locale, view, right)}`;
    const named = ordinals.length === 3 && pairs.every(pair => label(pair).length <= pairLabelLimit);
    const pitch = fieldPrefix(locale, view, field);

    return {
        text: `${pitch}${recordText(locale, 'whoPlayed')}`,
        keyboard: [
            ...chunks(
                pairs.map(([left, right]) => ({
                    text: named ? label([left, right]) : `${badgeOf(view, left)} – ${badgeOf(view, right)}`,
                    callback_data: recordCallback.build(view.game.id, 'j', `${left}-${right}`, position)
                })),
                named ? 1 : 3
            ),
            [
                ...(isNotEmptyArray(view.record.matches) ? [cardButton(view, locale, ['removeShort', 'd'])] : []),
                cardButton(view, locale, ['back', 'a', field])
            ]
        ]
    };
};
