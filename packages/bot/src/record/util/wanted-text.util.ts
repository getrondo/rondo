import { isDefined } from '@rnw-community/shared';

import { nameOf } from './name-of.util.ts';
import { recordText } from './record-text.util.ts';
import { scoreLabel } from './score-label.util.ts';
import { teamLabel } from './team-label.util.ts';

import type { EntryBodySchema, LocaleEnum } from '@rondo/contracts';
import type { GameViewInterface } from '@rondo/core';

// What the record would say if this change counted
export const wantedText = (locale: LocaleEnum, view: GameViewInterface, body: typeof EntryBodySchema.Type): string => {
    switch (body.kind) {
        case 'winner': {
            return teamLabel(locale, view, body.team);
        }
        case 'total': {
            return `${body.goals} ⚽ ${nameOf(view, body.playerId)}`;
        }
        case 'outcome': {
            return scoreLabel(locale, view, { teams: body.teams, score: null, winner: body.winner });
        }
        case 'score': {
            return scoreLabel(locale, view, { teams: body.teams, score: body.goals });
        }
        case 'credit': {
            return `⚽ ${isDefined(body.scorerId) ? nameOf(view, body.scorerId) : '…'}`;
        }
        case 'remove': {
            const index = view.record.matches.findIndex(({ id }) => id === body.targetId);
            const match = view.record.matches[index];

            return `🗑 ${isDefined(match) ? `${index + 1}. ${scoreLabel(locale, view, match)}` : recordText(locale, 'saysRemove')}`;
        }
        case 'leaves': {
            return `👋 ${teamLabel(locale, view, body.team)}`;
        }
        case 'reopen': {
            const match = view.record.matches.find(({ id }) => id === body.matchId);

            return `▶️ ${isDefined(match) ? scoreLabel(locale, view, match) : '…'}`;
        }
        case 'decline':
        case 'goal': {
            return '⚽';
        }
        default: {
            return body satisfies never;
        }
    }
};
