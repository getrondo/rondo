import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { listHeadline } from '../src/signups/list-headline';

const now = new Date(0);
const game = { startsAt: new Date(1), status: 'open', fieldsPlanned: 1, capacityMin: 10, capacityMax: 15 } as const;

it.effect('counts missing seats and whole teams on all pitches until kick-off', () =>
    Effect.sync(() => {
        expect(listHeadline('uk', game, 8, now)).toBe('Ще 2, і граємо');
        expect(listHeadline('uk', game, 11, now)).toBe('✅ Граємо. Ще 4 на третю команду');
        expect(listHeadline('uk', { ...game, capacityMax: 14 }, 11, now)).toBe('✅ Граємо. Ще 3 місця');
        expect(listHeadline('ru', { ...game, capacityMax: 14 }, 13, now)).toBe('✅ Играем. Ещё 1 место');
        expect(listHeadline('uk', game, 15, now)).toBe('✅ Повний склад');
        expect(listHeadline('ru', game, 8, now)).toBe('Ещё 2, и играем');
        expect(listHeadline('ru', { ...game, capacityMax: null }, 15, now)).toBe('✅ Играем. Ещё 5 на четвёртую команду');
        expect(listHeadline('uk', { ...game, capacityMax: null }, 100, now)).toBe('✅ Граємо. Ще 5 на команду №21');
        const two = { ...game, fieldsPlanned: 2, capacityMin: null, capacityMax: 30 };
        expect(listHeadline('uk', two, 21, now)).toBe('✅ Граємо. Ще 4 на п’яту команду');
        expect(listHeadline('ru', { ...two, capacityMin: 19 }, 21, now)).toBe('✅ Играем. Ещё 3 на шестую команду');
        expect(listHeadline('uk', { ...two, capacityMax: 8 }, 8, now)).toBe('✅ Повний склад');
        expect(listHeadline('uk', { ...game, capacityMin: 1, capacityMax: null }, 1, now)).toBe('✅ Граємо');
        expect(listHeadline('uk', game, 15, game.startsAt)).toBeNull();
        expect(listHeadline('uk', { ...game, status: 'cancelled' }, 15, game.startsAt)).toBe('❌ Гру скасовано');
        expect(listHeadline('ru', { ...game, status: 'moved' }, 2, now)).toBe('↪️ Перенесено');
    })
);

const seats = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 99 }));
it.effect.prop(
    'never promises a team above the limit or asks for zero players',
    { taken: seats, minimum: seats, maximum: seats, fields: seats },
    ({ taken, minimum, maximum, fields }) =>
        Effect.sync(() => {
            const input = { ...game, capacityMin: minimum, capacityMax: maximum, fieldsPlanned: 1 + (fields % 3) };
            const line = listHeadline('uk', input, taken, now) ?? '';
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
