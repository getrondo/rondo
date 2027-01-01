import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { cardButton } from '../util/card-button.util.ts';
import { goalPad } from '../util/goal-pad.util.ts';
import { matchTitle } from '../util/match-title.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { teamLabel } from '../util/team-label.util.ts';

import { resultCard } from './result-card.screen.ts';

import type { RecordCardInterface } from '../interface/record-card.interface.ts';
import type { RecordTapInterface } from '../interface/record-tap.interface.ts';
import type { PairType } from '@rondo/board';

export const scoreCard = (
    { view, user, args }: RecordTapInterface,
    teams: PairType,
    { field, position, op }: { readonly field: 1 | 2; readonly position: string; readonly op: string }
): RecordCardInterface => {
    const { locale } = user;
    const { goalLimit } = view.rules;
    if (view.teams.length > 2 && op === 'b' && isDefined(goalLimit) && goalLimit <= 3) {
        return resultCard(view, user, { teams, field, position, limit: goalLimit });
    }
    const first = op === 'c' || (op === 'h' && args[1] !== 'x') ? Number(args[1]) : null;
    const more = op === 'h' && args[2] === '1';
    const pair = teams.join('-');
    const shownPair = isDefined(first)
        ? `${teamLabel(locale, view, teams[0])} <b>${first}</b> : … ${teamLabel(locale, view, teams[1])}`
        : matchTitle(locale, view, { teams, field }).title;
    const numbers = goalPad(more, value => ({
        text: String(value),
        callback_data: isDefined(first)
            ? recordCallback.build(view.game.id, 's', pair, first, value, position)
            : recordCallback.build(view.game.id, 'c', pair, value, position)
    }));
    const remove =
        view.teams.length === 2 && isNotEmptyArray(view.record.matches) && !isDefined(first) && !more
            ? [[cardButton(view, locale, ['removeMatch', 'd'])]]
            : [];
    const previous =
        view.teams.length === 2 ? cardButton(view, locale, ['close', 'x']) : cardButton(view, locale, ['back', 'j', pair, position]);
    const back = isDefined(first) ? cardButton(view, locale, ['back', 'f', pair, position]) : previous;
    const page = cardButton(view, locale, [more ? 'back' : 'more', 'h', pair, first ?? 'x', Number(!more), position]);

    return {
        withBoard: view.teams.length === 2,
        text: recordText(locale, 'goalsOf', { pair: shownPair, team: teamLabel(locale, view, teams[isDefined(first) ? 1 : 0]) }),
        keyboard: [...numbers, [page], ...remove, ...(more ? [] : [[back]])]
    };
};
