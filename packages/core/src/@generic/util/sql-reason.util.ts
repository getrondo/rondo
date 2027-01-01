import * as Cause from 'effect/Cause';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

const isSqlFailure = Schema.is(
    Schema.TaggedStruct('SqlError', {
        reason: Schema.Struct({
            _tag: Schema.String,
            cause: Schema.Struct({ code: Schema.String.check(Schema.isPattern(/^[A-Z\d]{5}$/u)) })
        })
    })
);

export const sqlReason = (failure: unknown) => {
    // Drizzle wraps the driver failure in an Effect cause
    const cause = Predicate.hasProperty(failure, 'cause') ? failure.cause : null;
    const sql = Cause.isCause(cause) ? Cause.squash(cause) : failure;
    return isSqlFailure(sql) ? sql.reason : null;
};
