import { badgeOf } from './badge-of.util.ts';

import type { RecordedMatchInterface } from '@rondo/board';
import type { GameViewInterface } from '@rondo/core';

export const scoreLabel = (view: GameViewInterface, { teams, score }: Pick<RecordedMatchInterface, 'teams' | 'score'>): string =>
    `${badgeOf(view, teams[0])} ${score[0]}:${score[1]} ${badgeOf(view, teams[1])}`;
