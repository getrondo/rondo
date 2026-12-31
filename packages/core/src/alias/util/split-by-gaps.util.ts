import { isDefined } from '@rnw-community/shared';

import { maxGapDays } from '../constant/max-gap-days.constant.ts';

import type { AliasGameInterface } from '../interface/alias-game.interface.ts';

const dayMs = 24 * 60 * 60_000;

const daysBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / dayMs;

export const splitByGaps = (timeline: readonly AliasGameInterface[]): AliasGameInterface[][] => {
    const segments: AliasGameInterface[][] = [];

    for (const game of timeline) {
        const segment = segments.at(-1);
        const last = segment?.at(-1);

        if (isDefined(segment) && isDefined(last) && daysBetween(last.date, game.date) <= maxGapDays) {
            segment.push(game);
        } else {
            segments.push([game]);
        }
    }

    return segments;
};
