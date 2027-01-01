import { describe, expect, it } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { SessionStatusEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';

import { dayChoices } from '../../src/suggestion/util/day-choices.util.ts';
import { placeSizes } from '../../src/suggestion/util/place-sizes.util.ts';
import { predictGames } from '../../src/suggestion/util/predict-games.util.ts';
import { rankTimes } from '../../src/suggestion/util/rank-times.util.ts';
import { rankVenues } from '../../src/suggestion/util/rank-venues.util.ts';
import { sizeAt } from '../../src/suggestion/util/size-at.util.ts';
import { sizeOfPlace } from '../../src/suggestion/util/size-of-place.util.ts';
import { timeChoices } from '../../src/suggestion/util/time-choices.util.ts';

import type { PastGameInterface } from '../../src/suggestion/interface/past-game.interface.ts';
import type { PlannedGameInterface } from '../../src/suggestion/interface/planned-game.interface.ts';

const played = (
    { localDate, localTime }: { readonly localDate: string; readonly localTime: string },
    venueId: string | null,
    places: number | null
): PastGameInterface => ({
    localDate,
    localTime,
    venueId: isDefined(venueId) ? testId.venue(venueId) : null,
    capacityMax: places,
    fieldsPlanned: 1,
    status: SessionStatusEnum.PLAYED
});

const history: readonly PastGameInterface[] = [
    played({ localDate: '2026-11-20', localTime: '19:00' }, 'arena', 22),
    played({ localDate: '2026-11-20', localTime: '19:00' }, 'arena', 22),
    { ...played({ localDate: '2026-11-13', localTime: '19:00' }, 'arena', 24), fieldsPlanned: null },
    played({ localDate: '2026-11-06', localTime: '19:00' }, 'arena', 20),
    played({ localDate: '2026-10-30', localTime: '19:30' }, 'lake', 20),
    played({ localDate: '2026-11-23', localTime: '18:30' }, 'park', 17),
    played({ localDate: '2026-11-16', localTime: '18:30' }, 'park', null),
    played({ localDate: '2026-11-09', localTime: '19:00' }, 'park', 18),
    played({ localDate: '2026-11-02', localTime: '19:00' }, 'park', 18),
    played({ localDate: '2026-11-24', localTime: '20:00' }, null, null),
    played({ localDate: '2026-11-17', localTime: '20:00' }, null, null),
    played({ localDate: '2026-11-19', localTime: '20:00' }, null, null),
    played({ localDate: '2026-11-12', localTime: '20:00' }, null, null),
    { ...played({ localDate: '2026-11-21', localTime: '10:00' }, 'lake', 10), status: SessionStatusEnum.CANCELLED },
    { ...played({ localDate: '2026-11-14', localTime: '10:00' }, 'lake', 10), status: SessionStatusEnum.CANCELLED },
    played({ localDate: '2026-06-05', localTime: '18:00' }, 'old', 30),
    played({ localDate: '2026-06-12', localTime: '18:00' }, 'old', 30)
];
const venues = [
    { id: testId.venue('arena'), name: 'Arena' },
    { id: testId.venue('lake'), name: 'Lake' },
    { id: testId.venue('park'), name: 'Park' },
    { id: testId.venue('zoo'), name: 'Zoo' }
];
const fridayGame = {
    _tag: 'new',
    localDate: '2026-11-27',
    localTime: '19:00',
    venueId: testId.venue('arena'),
    fields: 1,
    places: 22,
    audience: []
} as const;
const mondayGame = {
    _tag: 'new',
    localDate: '2026-11-30',
    localTime: '18:30',
    venueId: testId.venue('park'),
    fields: 1,
    places: 18,
    audience: []
} as const;

describe('game predictions', () => {
    it('proposes tomorrow on a Thursday, then the next usual game', () => {
        expect(predictGames(history, [], '2026-11-26')).toEqual([fridayGame, mondayGame]);
    });

    it('proposes Monday first on a Sunday and on a Friday', () => {
        expect(predictGames(history, [], '2026-11-29')[0]).toEqual(mondayGame);
        expect(predictGames(history, [], '2026-11-27').map(game => game.localDate)).toEqual(['2026-11-30', '2026-12-04']);
        expect(predictGames(history, [], '2026-11-24')).toHaveLength(2);
    });

    it('never proposes today and skips days whose game already has a poll', () => {
        const planned: PlannedGameInterface[] = [{ sessionId: testId.session('s1'), localDate: '2026-11-27', hasPoll: true }];

        expect(predictGames(history, [], '2026-11-25').map(game => game.localDate)).toEqual(['2026-11-27', '2026-11-30']);
        expect(predictGames(history, planned, '2026-11-26').map(game => game.localDate)).toEqual(['2026-11-30', '2026-12-04']);
    });

    it('offers to post the poll of a planned game that has none', () => {
        const planned: PlannedGameInterface[] = [{ sessionId: testId.session('s1'), localDate: '2026-11-27', hasPoll: false }];

        expect(predictGames(history, planned, '2026-11-26')[0]).toEqual({
            _tag: 'announce',
            sessionId: testId.session('s1'),
            localDate: '2026-11-27',
            audience: []
        });
    });

    it('brings the chats its weekday was last posted to, so a second group gets its own game', () => {
        const wednesdays = [
            { ...played({ localDate: '2026-11-18', localTime: '20:00' }, 'lake', 16), chatIds: ['-2'] },
            { ...played({ localDate: '2026-11-11', localTime: '20:00' }, 'lake', 16), chatIds: ['-2'] }
        ];
        const both = { ...played({ localDate: '2026-11-20', localTime: '19:00' }, 'arena', 22), chatIds: ['-1', '-2'] };
        const candidates = predictGames([both, ...wednesdays, ...history], [], '2026-11-24');

        expect(candidates.map(game => [game.localDate, game.audience])).toEqual([
            ['2026-11-25', ['-2']],
            ['2026-11-27', ['-1', '-2']]
        ]);
    });

    it('has nothing to propose with too little history', () => {
        expect(predictGames([played({ localDate: '2026-11-20', localTime: '19:00' }, 'arena', 22)], [], '2026-11-26')).toEqual([]);
    });

    it('lists days from tomorrow with the usual ones first and today last while its time is ahead', () => {
        expect(dayChoices(history, '2026-11-25', { today: false })).toEqual([
            '2026-11-27',
            '2026-11-30',
            '2026-11-26',
            '2026-11-28',
            '2026-11-29',
            '2026-12-01'
        ]);
        expect(dayChoices(history, '2026-11-25', { today: true }).at(-1)).toBe('2026-11-25');
    });

    it('sorts places by the weekday, then by recent use, and keeps unused ones last', () => {
        expect(rankVenues(history, venues, '2026-12-04').map(entry => entry.id)).toEqual(['arena', 'lake', 'park', 'zoo']);
        expect(rankVenues(history, venues, '2026-11-30').map(entry => entry.id)).toEqual(['park', 'arena', 'lake', 'zoo']);
    });

    it('sorts times by use at that place and weekday, then falls back to the community', () => {
        expect(rankTimes(history, testId.venue('park'), '2026-11-30')).toEqual(['18:30', '19:00', '19:30', '18:00']);
        expect(rankTimes(history, testId.venue('zoo'), '2026-12-02')).toEqual(['19:00', '18:30', '19:30', '18:00']);
        expect(rankTimes([], null, '2026-12-02')).toEqual(['18:00', '18:30', '19:00', '19:30', '20:00', '20:30']);
    });

    it('offers the two usual times of the place and half an hour around the current one', () => {
        expect(timeChoices(history, testId.venue('park'), { localDate: '2026-11-30', current: '18:30' })).toEqual([
            '18:00',
            '18:30',
            '19:00'
        ]);
        expect(timeChoices(history, testId.venue('arena'), { localDate: '2026-12-04', current: '20:15' })).toEqual([
            '19:00',
            '19:30',
            '19:45',
            '20:15',
            '20:45'
        ]);
    });

    it('takes the usual full size of the place from its last games, skipping empty values', () => {
        expect(sizeAt(history, testId.venue('park'), '2026-11-30')).toEqual({ fields: 1, places: 18 });
        expect(sizeAt(history, testId.venue('arena'), '2026-12-04')).toEqual({ fields: 1, places: 22 });
        expect(sizeAt(history, testId.venue('zoo'), '2026-12-02')).toEqual({ fields: 1, places: 18 });
        expect(sizeAt([], null, '2026-12-02')).toEqual({ fields: null, places: null });
    });

    it('lists the most used sizes of the place', () => {
        expect(placeSizes(history, testId.venue('arena'))).toEqual([22, 24, 20]);
        expect(placeSizes([], testId.venue('arena'))).toEqual([]);
        expect(sizeOfPlace(history, testId.venue('park'))).toEqual({ fields: 1, places: 18 });
        expect(sizeOfPlace(history, testId.venue('zoo'))).toEqual({ fields: null, places: null });
    });
});
