import { expect, it } from '@effect/vitest';
import { LocaleEnum, SessionStatusEnum } from '@rondo/contracts';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { listHeadline } from '../../src/signup/util/list-headline.util.ts';

const epoch = new Date(0);
const now = epoch;
const game = { startsAt: new Date(1), status: SessionStatusEnum.OPEN, fieldsPlanned: 1, capacityMin: 10, capacityMax: 15 } as const;

it.effect('counts missing seats and whole teams on all pitches until kick-off', () =>
    Effect.sync(() => {
        expect(listHeadline({ locale: LocaleEnum.UK, game, taken: 8, now })).toBe('Ще 2, і граємо');
        expect(listHeadline({ locale: LocaleEnum.EN, game, taken: 12, now })).toBe('✅ Game on. 3 more for a third team');
        expect(listHeadline({ locale: LocaleEnum.DE, game, taken: 12, now })).toBe('✅ Wir spielen. Noch 3 für ein drittes Team');
        expect(listHeadline({ locale: LocaleEnum.UK, game, taken: 11, now })).toBe('✅ Граємо. Ще 4 на третю команду');
        expect(listHeadline({ locale: LocaleEnum.UK, game: { ...game, capacityMax: 14 }, taken: 11, now })).toBe('✅ Граємо. Ще 3 місця');
        expect(listHeadline({ locale: LocaleEnum.DE, game: { ...game, capacityMax: 14 }, taken: 13, now })).toBe(
            '✅ Wir spielen. Noch 1 Platz'
        );
        expect(listHeadline({ locale: LocaleEnum.UK, game, taken: 15, now })).toBe('✅ Повний склад');
        expect(listHeadline({ locale: LocaleEnum.DE, game, taken: 8, now })).toBe('Noch 2, dann spielen wir');
        expect(listHeadline({ locale: LocaleEnum.DE, game: { ...game, capacityMax: null }, taken: 15, now })).toBe(
            '✅ Wir spielen. Noch 5 für Team 4'
        );
        expect(listHeadline({ locale: LocaleEnum.UK, game: { ...game, capacityMax: null }, taken: 100, now })).toBe(
            '✅ Граємо. Ще 5 на команду №21'
        );
        const two = { ...game, fieldsPlanned: 2, capacityMin: null, capacityMax: 30 };
        expect(listHeadline({ locale: LocaleEnum.UK, game: two, taken: 21, now })).toBe('✅ Граємо. Ще 4 на п’яту команду');
        expect(listHeadline({ locale: LocaleEnum.DE, game: { ...two, capacityMin: 19 }, taken: 21, now })).toBe(
            '✅ Wir spielen. Noch 3 für Team 6'
        );
        expect(listHeadline({ locale: LocaleEnum.UK, game: { ...two, capacityMax: 8 }, taken: 8, now })).toBe('✅ Повний склад');
        expect(listHeadline({ locale: LocaleEnum.UK, game: { ...game, capacityMin: 1, capacityMax: null }, taken: 1, now })).toBe(
            '✅ Граємо'
        );
        expect(listHeadline({ locale: LocaleEnum.UK, game, taken: 15, now: game.startsAt })).toBeNull();
        expect(
            listHeadline({ locale: LocaleEnum.UK, game: { ...game, status: SessionStatusEnum.CANCELLED }, taken: 15, now: game.startsAt })
        ).toBe('❌ Гру скасовано');
        expect(listHeadline({ locale: LocaleEnum.DE, game: { ...game, status: SessionStatusEnum.MOVED }, taken: 2, now })).toBe(
            '↪️ Verschoben'
        );
    })
);

const seats = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 99 }));
it.effect.prop(
    'never promises a team above the limit or asks for zero players',
    { taken: seats, minimum: seats, maximum: seats, fields: seats },
    ({ taken, minimum, maximum, fields }) =>
        Effect.sync(() => {
            const input = { ...game, capacityMin: minimum, capacityMax: maximum, fieldsPlanned: 1 + (fields % 3) };
            const line = listHeadline({ locale: LocaleEnum.UK, game: input, taken, now }) ?? '';
            const missing = Number(/Ще (\d+)/u.exec(line)?.[1] ?? 0);
            if (taken >= maximum) {
                expect(line).toBe('✅ Повний склад');
            } else if (taken < minimum) {
                expect(missing).toBe(Math.min(minimum, maximum) - taken);
            } else if (line.includes('команду')) {
                expect(missing).toBeGreaterThan(0);
                expect(taken + missing).toBeLessThanOrEqual(maximum);
                expect((taken + missing) % Math.floor(minimum / (2 * input.fieldsPlanned))).toBe(0);
            } else {
                expect(missing).toBe(maximum - taken);
            }
        })
);
