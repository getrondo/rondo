import * as Schema from 'effect/Schema';

import { CalendarDateSchema } from '../../@generic/schema/calendar-date.schema.ts';
import { SessionStatusEnum } from '../../session/enum/session-status.enum.ts';
import { SportEnum } from '../../session/enum/sport.enum.ts';

export const GameDecisionRowSchema = Schema.Struct({
    date: CalendarDateSchema,
    sport: Schema.Enum(SportEnum),
    status: Schema.Literals([SessionStatusEnum.PLAYED, SessionStatusEnum.CANCELLED])
});
