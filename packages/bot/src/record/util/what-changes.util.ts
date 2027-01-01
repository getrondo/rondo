import { isDefined } from '@rnw-community/shared';
import { winnerOf, type GameViewInterface } from '@rondo/core';

import { nameOf } from './name-of.util.ts';
import { scoreLabel } from './score-label.util.ts';
import { teamLabel } from './team-label.util.ts';
import { wantedText } from './wanted-text.util.ts';

import type { EntryBodySchema, LocaleEnum } from '@rondo/contracts';

export const whatChanges = (locale: LocaleEnum, view: GameViewInterface, body: typeof EntryBodySchema.Type): string => {
    if (body.kind === 'total') {
        return `${nameOf(view, body.playerId)} ⚽ ${view.record.totals.get(body.playerId) ?? 0} → ${body.goals}`;
    }

    const wanted = wantedText(locale, view, body);
    if (body.kind === 'winner') {
        const winner = winnerOf(view);
        return isDefined(winner) ? `🏆 ${teamLabel(locale, view, winner)} → ${wanted}` : `🏆 ${wanted}`;
    }

    const match = body.kind === 'score' || body.kind === 'outcome' ? view.record.matches.find(({ id }) => id === body.matchId) : null;
    return isDefined(match) ? `${scoreLabel(locale, view, match)} → ${wanted}` : wanted;
};
