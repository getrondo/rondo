import { expect, it } from '@effect/vitest';
import { SessionStatusEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';

import { addDays } from '../../src/@generic/util/add-days.util.ts';
import { addMillis } from '../../src/@generic/util/add-millis.util.ts';
import { instantOf } from '../../src/session/util/instant-of.util.ts';
import { dueGames } from '../../src/suggestion/util/due-games.util.ts';

const hour = 3_600_000;
const timezone = 'Europe/Vienna';
const due = (localDate: string, leads: readonly number[], hoursBefore: number) => {
    const now = addMillis(instantOf(localDate, '19:00', timezone), -hoursBefore * hour);
    const history = leads.map((lead, index) => ({
        localDate: addDays(localDate, -7 * (index + 1)),
        localTime: '19:00',
        venueId: testId.venue('north'),
        fieldsPlanned: 1,
        capacityMax: 22,
        status: SessionStatusEnum.PLAYED,
        lead: lead * hour
    }));
    return dueGames(history, now, timezone);
};

it('uses the median of at least three dates within a six hour spread', () => {
    const day = '2026-11-27';
    expect(due(day, [30, 33], 33)).toEqual([]);
    expect(due(day, [30, 33, 36], 33)).toMatchObject([{ localDate: day }]);
    expect(due(day, [30, 33, 36.01], 33)).toEqual([]);
    expect(due(day, [33, 33, 33, 33, 33, 33, 48], 33)).toHaveLength(1);
    expect(due(day, [33, 33, 33, 33, 33, 48], 33)).toEqual([]);
    expect(due(day, [30, 32, 34, 36], 33)).toHaveLength(1);
    expect(due(day, [30, 32, 34, 36], 33.01)).toEqual([]);
});

it('limits catch-up to three hours and requires twelve hours left, including same-day games', () => {
    const day = '2026-11-27';
    expect(due(day, [33, 33, 33], 30)).toMatchObject([{ dueAt: new Date('2026-11-26T09:00:00Z') }]);
    expect(due(day, [33, 33, 33], 29.99)).toEqual([]);
    expect(due(day, [12, 12, 12], 12)).toHaveLength(1);
    expect(due(day, [12, 12, 12], 11.99)).toEqual([]);
});

it('uses local kickoff in both seasons and elapsed time across the clock change', () => {
    for (const [day, start] of [
        ['2026-07-03', '17:00'],
        ['2026-11-27', '18:00'],
        ['2026-03-29', '17:00'],
        ['2026-10-25', '18:00']
    ] as const) {
        expect(due(day, [33, 33, 33], 33)).toMatchObject([{ startsAt: new Date(`${day}T${start}:00Z`) }]);
    }
});
