import { CalendarDateSchema } from '@rondo/contracts';
import { isCalendarDate } from '@rondo/core';
import * as Schema from 'effect/Schema';

export const IsoDateSchema = CalendarDateSchema.annotate({ description: 'ISO date YYYY-MM-DD' }).check(
    Schema.makeFilter(date => isCalendarDate(Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8))), {
        expected: 'a real calendar date in YYYY-MM-DD format'
    })
);
