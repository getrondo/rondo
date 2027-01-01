import { type GameViewInterface, teamName } from '@rondo/core';

import { badgeOf } from './badge-of.util.ts';
import { recordText } from './record-text.util.ts';

import type { LocaleEnum } from '@rondo/contracts';

export const teamLabel = (locale: `${LocaleEnum}`, view: GameViewInterface, ordinal: number): string => {
    const badge = badgeOf(view, ordinal);

    return ordinal === 0
        ? `🤝 ${recordText(locale, 'draw')}`
        : `${badge} ${teamName(
              locale,
              badge,
              view.teams.findIndex(team => team.ordinal === ordinal)
          )}`;
};
