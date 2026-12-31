import * as Schema from 'effect/Schema';

export const CalendarDateSchema = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u));
