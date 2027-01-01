import { isDefined, isNotEmptyString, isNotEmptyArray } from '@rnw-community/shared';
import { type GameViewInterface, chunks } from '@rondo/core';

import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';
import { badgeOf } from '../util/badge-of.util.ts';
import { cardButton } from '../util/card-button.util.ts';
import { recordText } from '../util/record-text.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CardUserInterface } from '../interface/card-user.interface.ts';

const namesPerPage = 12;

export const playersCard = (view: GameViewInterface, { locale, personId }: CardUserInterface, page: number): ScreenInterface => {
    const others = view.players.filter(player => player.personId !== personId);
    const shown = others.slice(page * namesPerPage, (page + 1) * namesPerPage);
    const turns = [
        ...(page > 0 ? [{ text: '◀️', callback_data: recordCallback.build(view.game.id, 'p', page - 1) }] : []),
        ...((page + 1) * namesPerPage < others.length
            ? [{ text: '▶️', callback_data: recordCallback.build(view.game.id, 'p', page + 1) }]
            : [])
    ];

    return {
        text: recordText(locale, 'whoScored'),
        keyboard: [
            ...chunks(
                shown.map(({ personId: playerId, name, team }) => {
                    const goals = view.record.totals.get(playerId) ?? 0;
                    const label = [isDefined(team) ? badgeOf(view, team) : '', name].filter(part => isNotEmptyString(part)).join(' ');

                    return {
                        text: fitLabel(goals > 0 ? `${label} · ${goals}` : label, buttonBudget(2)),
                        callback_data: recordCallback.build(view.game.id, 'q', toShortId(playerId))
                    };
                }),
                2
            ),
            ...(isNotEmptyArray(turns) ? [turns] : []),
            [cardButton(view, locale, ['back', 'g']), cardButton(view, locale, ['ready', 'x'])]
        ]
    };
};
