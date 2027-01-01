import { isDefined } from '@rnw-community/shared';

import { badgeOf } from './badge-of.util.ts';
import { recordText } from './record-text.util.ts';

import type { RecordedMatchType } from '@rondo/board';
import type { LocaleEnum } from '@rondo/contracts';
import type { GameViewInterface } from '@rondo/core';

export const scoreLabel = (
    locale: LocaleEnum,
    view: GameViewInterface,
    {
        teams,
        score,
        winner,
        bold,
        compact
    }: Pick<RecordedMatchType, 'teams' | 'score' | 'winner'> & { readonly bold?: boolean; readonly compact?: boolean }
): string => {
    const [left, right] = teams.map(team => badgeOf(view, team));
    if (isDefined(score)) {
        const result = score.join(':');
        return `${left} ${bold === true ? `<b>${result}</b>` : result} ${right}`;
    }
    if (winner === 0) {
        return `${left} 🤝 ${right}`;
    }
    const won = compact === true ? '>' : recordText(locale, 'won');
    return winner === teams[0] ? `${left} ${won} ${right}` : `${right} ${won} ${left}`;
};
