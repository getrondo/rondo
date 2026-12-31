import * as Schema from 'effect/Schema';

import { CalendarDateSchema } from '../../@generic/schema/calendar-date.schema.ts';

export const ApprovalRowSchema = Schema.Struct({
    raw: Schema.NonEmptyString,
    tgUserId: Schema.BigIntFromString.check(Schema.isGreaterThanBigInt(0n)),
    messageId: Schema.FiniteFromString,
    date: CalendarDateSchema,
    chatId: Schema.optional(Schema.NumberFromString.check(Schema.isInt()))
});
