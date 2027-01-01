import { isDefined, isError } from '@rnw-community/shared';
import { TelegramApiError } from '@rondo/telegram';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../error/action-failed.error.ts';

const isSqlFailure = Schema.is(
    Schema.TaggedStruct('SqlError', {
        reason: Schema.Struct({
            _tag: Schema.String,
            cause: Schema.Struct({ code: Schema.String.check(Schema.isPattern(/^[A-Z\d]{5}$/u)) })
        })
    })
);

const codeOf = (failure: unknown): string => {
    if (Schema.is(ActionFailedError)(failure)) {
        return `${failure._tag} ${failure.failure.code}`;
    }

    if (Schema.is(TelegramApiError)(failure)) {
        return `${failure._tag} ${failure.method}`;
    }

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

const reasonCode = (reason: Cause.Reason<unknown>): string => {
    if (Cause.isFailReason(reason)) {
        return codeOf(reason.error);
    }

    return Cause.isDieReason(reason) ? `defect ${codeOf(reason.defect)}` : 'interrupted';
};

// The message of a failure may carry query parameters, and with them the words of a player
export const causeCodes = (cause: unknown): string => {
    if (!Cause.isCause(cause)) {
        return codeOf(cause);
    }

    return cause.reasons
        .map(reason => {
            const parts = [reasonCode(reason)];
            let frame = Context.getOrUndefined(Cause.reasonAnnotations(reason), Cause.StackTrace);

            // Our spans are Service.operation names. Library frames can include query text.
            while (isDefined(frame)) {
                if (/^[A-Za-z]+\.[A-Za-z]+$/u.test(frame.name)) {
                    parts.push(frame.name);
                }
                frame = frame.parent;
            }

            return parts.join(' ');
        })
        .join(', ');
};
