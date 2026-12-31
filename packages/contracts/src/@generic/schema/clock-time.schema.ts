import * as Schema from 'effect/Schema';

export const ClockTimeSchema = Schema.String.check(Schema.isPattern(/^\d{2}:\d{2}$/u));
