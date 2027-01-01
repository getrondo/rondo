import { SessionStatusEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';
import { addDays, weekdayOf } from '@rondo/core';

import type { SeasonGameInterface } from '../interface/season-game.interface.ts';

const firstFriday = '2026-01-02';

const weeks = 47;

const fridayPlaces = (week: number): number => [22, 22, 22, 24, 22, 20, 22, 22, 21, 22][week % 10] ?? 22;

export const syntheticSeason = (): SeasonGameInterface[] => {
    const games: SeasonGameInterface[] = [];

    for (let week = 0; week < weeks; week += 1) {
        const friday = addDays(firstFriday, week * 7);
        const monday = addDays(friday, 3);
        const isNewPlace = week === 23;

        if (week % 9 !== 8) {
            games.push({
                localDate: friday,
                localTime: '19:00',
                venueId: testId.venue(isNewPlace ? '019ab2c3-0000-7000-8000-000000000004' : '019ab2c3-0000-7000-8000-000000000001'),
                fieldsPlanned: 1,
                capacityMax: isNewPlace ? 22 : fridayPlaces(week),
                status: SessionStatusEnum.PLAYED,
                kind: isNewPlace ? 'new-place' : 'usual'
            });
        }

        if (week % 13 !== 12) {
            games.push({
                localDate: monday,
                localTime: monday >= '2026-10-01' ? '18:30' : '19:00',
                venueId: testId.venue('019ab2c3-0000-7000-8000-000000000002'),
                fieldsPlanned: 1,
                capacityMax: week % 7 === 3 ? 17 : 18,
                status: SessionStatusEnum.PLAYED,
                kind: 'usual'
            });
        }

        if (week % 10 === 5) {
            games.push({
                localDate: addDays(friday, 5),
                localTime: '19:30',
                venueId: testId.venue('019ab2c3-0000-7000-8000-000000000003'),
                fieldsPlanned: 2,
                capacityMax: 24,
                status: SessionStatusEnum.PLAYED,
                kind: 'one-off'
            });
        }
    }

    return games.toSorted((left, right) => left.localDate.localeCompare(right.localDate)).filter(game => weekdayOf(game.localDate) >= 0);
};
