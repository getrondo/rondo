import { isDefined } from '@rnw-community/shared';
import { chunks, type GameViewInterface } from '@rondo/core';

import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';
import { cardButton } from '../util/card-button.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { teamLabel } from '../util/team-label.util.ts';

import type { MenuButtonInterface } from '../../@generic/interface/menu-button.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CardUserInterface } from '../interface/card-user.interface.ts';
import type { PairType } from '@rondo/board';
import type { MatchIdType } from '@rondo/contracts';

const numbers = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

const numberRows = (dataOf: (value: number) => string): MenuButtonInterface[][] =>
    chunks(
        numbers.map(value => ({ text: String(value), callback_data: dataOf(value) })),
        5
    );

export const scoreCard = (
    view: GameViewInterface,
    { locale }: CardUserInterface,
    { teams, first, matchId }: { readonly teams: PairType; readonly first: number | null; readonly matchId: MatchIdType }
): ScreenInterface => {
    const pair = `${teams[0]}-${teams[1]}`;
    const shownPair = isDefined(first)
        ? `${teamLabel(locale, view, teams[0])} <b>${first}</b> : … ${teamLabel(locale, view, teams[1])}`
        : `${teamLabel(locale, view, teams[0])} – ${teamLabel(locale, view, teams[1])}`;
    const dataOf = (value: number) =>
        isDefined(first)
            ? recordCallback.build(view.game.id, 's', pair, first, value, toShortId(matchId))
            : recordCallback.build(view.game.id, 'c', pair, value, toShortId(matchId));

    return {
        text: recordText(locale, 'goalsOf', { pair: shownPair, team: teamLabel(locale, view, teams[isDefined(first) ? 1 : 0]) }),
        keyboard: [
            ...numberRows(dataOf),
            [isDefined(first) ? cardButton(view, locale, ['back', 'f', pair, toShortId(matchId)]) : cardButton(view, locale, ['back', 'a'])]
        ]
    };
};
