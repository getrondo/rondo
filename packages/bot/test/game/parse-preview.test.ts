import { describe, it, expect } from '@effect/vitest';
import { LocaleEnum } from '@rondo/contracts';
import { formatSessionLabel } from '@rondo/core';

import { parseDate } from '../../src/game/util/parse-date.util.ts';
import { parsePreview } from '../../src/game/util/parse-preview.util.ts';
import { parseTime } from '../../src/game/util/parse-time.util.ts';

const today = '2026-11-26';

describe('typed preview values', () => {
    it('uses the same times in single fields and in a preview with a weekday', () => {
        for (const time of ['19:30', '19.30', '19 30', '19.30 Uhr', '7:30 pm']) {
            expect(parseTime(time)).toEqual({ _tag: 'time', value: '19:30' });
            expect(parsePreview(`Fr ${time}, 18 Plätze`, today)).toEqual({ date: '2026-11-27', time: '19:30', places: 18 });
        }
        for (const time of ['19 Uhr', '7 pm']) {
            expect(parseTime(time)).toEqual({ _tag: 'time', value: '19:00' });
            expect(parsePreview(time, today)).toEqual({ time: '19:00' });
        }
        expect(parseTime('12 am')).toEqual({ _tag: 'time', value: '00:00' });
        expect(parseTime('12 pm')).toEqual({ _tag: 'time', value: '12:00' });
        expect(parseTime('19 pm')).toEqual({ _tag: 'bad' });
    });
    it('reads calendar dates, relative days and weekday names in all three languages', () => {
        for (const [words, date] of [
            [['5.12', '5.12.', '05.12.2026'], '2026-12-05'],
            [['сьогодні', 'today', 'heute'], today],
            [['завтра', 'tomorrow', 'morgen', 'Пт', 'пʼятниця', 'Friday', 'Fri', 'Fr.', 'Freitag'], '2026-11-27'],
            [['вівторок', 'Вт', 'Tue', 'Di.'], '2026-12-01'],
            [['середа', 'Ср', 'Wednesday', 'Mittwoch'], '2026-12-02']
        ] as const) {
            for (const word of words) {
                expect(parseDate(word, today)).toEqual({ _tag: 'date', value: date });
                expect(parsePreview(`${word} 19:30 18`, today)).toEqual({ date, time: '19:30', places: 18 });
            }
        }
        expect(parsePreview('Пт 20:00, 16 мест', today)).toEqual({ date: '2026-11-27', time: '20:00', places: 16 });
        expect(parsePreview('22 місця', today)).toEqual({ places: 22 });
        expect(parsePreview('місць 18', today)).toBeNull();
        expect(parsePreview('приду в 19:30', today)).toBeNull();
    });
    it('reads the dates on its own labels and keeps dotted times distinct', () => {
        for (const locale of Object.values(LocaleEnum)) {
            const label = formatSessionLabel(locale, { localDate: '2026-11-27', localTime: '19:30' });
            expect(parsePreview(label, today)).toEqual({ date: '2026-11-27', time: '19:30' });
        }
        expect(parsePreview('пт 05.12', '2025-11-26')).toEqual({ date: '2025-12-05' });
        expect(parsePreview('пт 05.12', today)).toEqual({ notice: 'badDate' });
        expect(parsePreview('19.30, 18 spots', today)).toEqual({ time: '19:30', places: 18 });
        expect(parsePreview('5.12 19.30, 18 Plätze', today)).toEqual({ date: '2026-12-05', time: '19:30', places: 18 });
        expect(parsePreview('5.12 19.05', today)).toEqual({ date: '2026-12-05', time: '19:05' });
    });
    it('keeps short and declined weekday names', () => {
        for (const [words, date] of [
            [['по', 'понед'], '2026-11-30'],
            [['че'], '2026-12-03'],
            [['пя', 'пʼ', "п'", 'пятниця'], '2026-11-27'],
            [['су', 'суботу'], '2026-11-28'],
            [['во', 'не'], '2026-11-29']
        ] as const) {
            for (const word of words) {
                expect(parsePreview(`${word} 19:30`, today)).toEqual({ date, time: '19:30' });
            }
        }
        expect(parsePreview('суботу 18:00', today)).toEqual({ date: '2026-11-28', time: '18:00' });
        expect(parsePreview('неділю 18 місць', today)).toEqual({ date: '2026-11-29', places: 18 });
        expect(parsePreview('пн 19:30, 18 місць', today)).toEqual({ date: '2026-11-30', time: '19:30', places: 18 });
    });
    it('rejects conflicting tokens instead of applying just one', () => {
        expect(parsePreview('31.02', today)).toEqual({ notice: 'badDate' });
        expect(parsePreview('Fri Mon 19:30', today)).toEqual({ notice: 'badDate' });
        expect(parsePreview('Fr 19.30 20:30', today)).toEqual({ notice: 'badTime' });
        expect(parsePreview('18 spots, 20 spots', today)).toEqual({ notice: 'badPlaces' });
        expect(parsePreview('Fr 19.75', today)).toEqual({ notice: 'badTime' });
    });
});
