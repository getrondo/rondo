import { isNotEmptyArray, isDefined, isEmptyArray } from '@rnw-community/shared';

import { addDays } from '../../@generic/util/add-days.util.ts';

import { nextOn } from './next-on.util.ts';
import { onWeekdayOf } from './on-weekday-of.util.ts';
import { patternOf } from './pattern-of.util.ts';
import { rankBy } from './rank-by.util.ts';
import { sizeAt } from './size-at.util.ts';
import { usualWeekdays } from './usual-weekdays.util.ts';

import type { GamePlanInterface } from '../interface/game-plan.interface.ts';
import type { PastGameInterface } from '../interface/past-game.interface.ts';
import type { PlannedGameInterface } from '../interface/planned-game.interface.ts';
import type { GameCandidateType } from '../type/game-candidate.type.ts';

const candidateCount = 2;

const audienceOn = (pattern: readonly PastGameInterface[], localDate: string): readonly string[] =>
    onWeekdayOf(pattern, localDate).find(game => isNotEmptyArray(game.chatIds ?? []))?.chatIds ?? [];

export const predictGames = (
    games: readonly PastGameInterface[],
    planned: readonly PlannedGameInterface[],
    today: string
): GameCandidateType[] => {
    const pattern = patternOf(games, today);
    const usualGameOn = (localDate: string): GamePlanInterface | null => {
        const [combination] = rankBy(onWeekdayOf(pattern, localDate), today, game => `${game.venueId}|${game.localTime}`);
        const sample = pattern.find(game => `${game.venueId}|${game.localTime}` === combination);

        return isDefined(sample)
            ? {
                  localDate,
                  localTime: sample.localTime,
                  venueId: sample.venueId,
                  ...sizeAt(games, sample.venueId, localDate),
                  audience: audienceOn(pattern, localDate)
              }
            : null;
    };

    const candidateOn = (weekday: number): GameCandidateType | null => {
        for (let week = 0; week < 4; week += 1) {
            const localDate = nextOn(weekday, addDays(today, 1 + week * 7));
            const existing = planned.filter(game => game.localDate === localDate);
            const unannounced = existing.find(game => !game.hasPoll);

            if (isDefined(unannounced)) {
                return { _tag: 'announce', sessionId: unannounced.sessionId, localDate, audience: audienceOn(pattern, localDate) };
            }

            const usual = isEmptyArray(existing) ? usualGameOn(localDate) : null;

            if (isDefined(usual)) {
                return { _tag: 'new', ...usual };
            }
        }

        return null;
    };

    return usualWeekdays(pattern, today)
        .map(candidateOn)
        .filter(candidate => isDefined(candidate))
        .toSorted((left, right) => left.localDate.localeCompare(right.localDate))
        .slice(0, candidateCount);
};
