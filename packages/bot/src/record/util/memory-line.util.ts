import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { tableDecides } from '@rondo/board';
import { badges, teamName, type GameViewInterface } from '@rondo/core';

import { labelWidth } from '../../@generic/util/label-width.util.ts';

import { badgeOf } from './badge-of.util.ts';
import { recordText } from './record-text.util.ts';
import { singleScore } from './single-score.util.ts';

import type { LocaleEnum } from '@rondo/contracts';

export const memoryLine = (locale: LocaleEnum, view: GameViewInterface) => {
    const { record, teams, official, standings } = view;
    if (
        teams.length < 2 ||
        isNotEmptyArray(record.waiting) ||
        record.matches.some(match => !match.isFinal) ||
        (isDefined(official) && isDefined(record.winner) && official !== record.winner)
    ) {
        return null;
    }
    const prefix = `${recordText(locale, 'yearAgo')}:`;
    const colour = (ordinal: number) => {
        const badge = badgeOf(view, ordinal);
        return badges.some(entry => entry.badge === badge) ? badge : null;
    };
    if (teams.length > 2) {
        const winner = official ?? (tableDecides(standings) ? record.winner : null);
        const badge = isDefined(winner) ? colour(winner) : null;
        return isDefined(badge) ? `${prefix} 🏆 ${badge} ${teamName(locale, badge, 0)}` : null;
    }
    const match = singleScore(record);
    if (!isDefined(match)) {
        return null;
    }
    const a = colour(match.left);
    const b = colour(match.right);
    if (!isDefined(a) || !isDefined(b) || a === b) {
        return null;
    }
    const left = teamName(locale, a, 0);
    const right = teamName(locale, b, 0);
    const full = `${prefix} ${a} ${left} ${match.score} ${b} ${right}`;

    return labelWidth(full) <= 35 ? full : `${prefix} ${left} ${match.score} ${right}`;
};
