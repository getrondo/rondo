import { isDefined } from '@rnw-community/shared';

import { recordCallback } from '../../@generic/util/record-callback.util.ts';
import { badgeOf } from '../util/badge-of.util.ts';
import { cardButton } from '../util/card-button.util.ts';
import { matchTurn } from '../util/match-turn.util.ts';
import { recordText } from '../util/record-text.util.ts';

import { matchesCard } from './matches-card.screen.ts';
import { scoreCard } from './score-card.screen.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { RecordTapInterface } from '../interface/record-tap.interface.ts';
import type { PairType } from '@rondo/board';

export const fieldCard = (tap: RecordTapInterface, pair: PairType | null): ScreenInterface => {
    const { view, user, args } = tap;
    const { locale } = user;
    const [op, chosen] = args;
    const pitches = view.rules.fieldCount === 2 ? ([1, 2] as const) : ([1] as const);
    const fields = pitches.flatMap(field => {
        const turn = matchTurn(view, field);
        const choice = chosen === String(field) ? pair : null;
        const uncertain = (isDefined(turn.ask) || turn.waiting) && !isDefined(choice);
        if (op === 'b' && uncertain) {
            return [];
        }
        return [{ field, teams: choice ?? turn.teams, position: turn.position, uncertain }];
    });

    // A teammate may have answered one pitch since the score picker was sent
    const [only] = fields;
    if (!isDefined(only)) {
        return matchesCard(view, user, { field: 1 });
    }
    if (fields.length === 1) {
        return op === 'b'
            ? scoreCard(tap, only.teams, { field: only.field, position: only.position, op })
            : matchesCard(view, user, { field: only.field });
    }
    const buttons = fields.map(({ field, teams, position, uncertain }) => {
        const data =
            op === 'b'
                ? recordCallback.build(view.game.id, 'b', teams.join('-'), position)
                : recordCallback.build(view.game.id, 'i', field);
        const label = recordText(locale, 'field', { field });
        const badges = teams.map(team => badgeOf(view, team)).join(' – ');
        return { text: uncertain ? label : `${label} · ${badges}`, callback_data: data };
    });
    return {
        text: recordText(locale, 'whichField'),
        keyboard: [buttons, [cardButton(view, locale, ['back', 'a'])]]
    };
};
