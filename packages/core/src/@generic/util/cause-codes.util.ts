import { isError } from '@rnw-community/shared';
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

const codeOf = (failure: unknown): string => {
    if (Predicate.hasProperty(failure, '_tag') && Predicate.isString(failure._tag)) {
        // Drizzle wraps the driver failure in an Effect cause
        const cause = Predicate.hasProperty(failure, 'cause') ? failure.cause : null;
        const sql = Cause.isCause(cause) ? Cause.squash(cause) : failure;
        if (isSqlFailure(sql)) {
            return `${failure._tag} ${sql.reason._tag} ${sql.reason.cause.code}`;
        }

        return isError(cause) ? `${failure._tag} ${cause.name}` : failure._tag;
    }

    return isError(failure) ? failure.name : 'unknown';
};

// The message of a failure may carry query parameters, and with them the words of a player
export const causeCodes = (cause: unknown): string => {
    if (!Cause.isCause(cause)) {
        return codeOf(cause);
    }

    return cause.reasons
        .map(reason => {
            if (Cause.isFailReason(reason)) {
                return codeOf(reason.error);
            }

            return Cause.isDieReason(reason) ? `defect ${codeOf(reason.defect)}` : 'interrupted';
        })
        .join(', ');
};
