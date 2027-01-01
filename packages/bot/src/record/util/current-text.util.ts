import { isDefined } from '@rnw-community/shared';
import { type GameViewInterface, winnerOf } from '@rondo/core';

import { scoreLabel } from './score-label.util.ts';
import { teamLabel } from './team-label.util.ts';
import { wantedText } from './wanted-text.util.ts';

import type { LocaleEnum, EntryBodySchema } from '@rondo/contracts';

export const currentText = (locale: `${LocaleEnum}`, view: GameViewInterface, body: typeof EntryBodySchema.Type): string | null => {
    if (body.kind === 'winner') {
        const winner = winnerOf(view);

        return isDefined(winner) ? teamLabel(locale, view, winner) : null;
    }

    if (body.kind === 'total') {
        return wantedText(locale, view, { ...body, goals: view.record.totals.get(body.playerId) ?? 0 });
    }

    const match = body.kind === 'score' ? view.record.matches.find(({ id }) => id === body.matchId) : null;

    return isDefined(match) ? scoreLabel(view, match) : null;
};
