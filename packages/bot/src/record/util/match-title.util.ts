import { isDefined } from '@rnw-community/shared';

import { recordText } from './record-text.util.ts';
import { teamLabel } from './team-label.util.ts';

import type { PairType } from '@rondo/board';
import type { LocaleEnum } from '@rondo/contracts';
import type { GameViewInterface } from '@rondo/core';

export const matchTitle = (
    locale: LocaleEnum,
    view: GameViewInterface,
    { teams, field }: { readonly teams: PairType; readonly field: 1 | 2 }
) => {
    const active = view.record.active.get(field);
    const number = (isDefined(active) ? view.record.matches.indexOf(active) : view.record.matches.length) + 1;
    const split = view.rules.fieldCount === 2;
    const label = split ? recordText(locale, 'field', { field }) : recordText(locale, 'numbered', { number });
    const pair = `${teamLabel(locale, view, teams[0])} – ${teamLabel(locale, view, teams[1])}`;
    if (view.teams.length === 2) {
        return { title: `<b>${pair}</b>`, number };
    }
    // The dash needs a word joiner even between nonbreaking spaces to wrap the pair as a unit
    const names = split ? pair.replaceAll(' ', '\u00A0').replace('–', '–\u2060') : pair;

    return { title: `<b>${label} · ${names}</b>`, number };
};
