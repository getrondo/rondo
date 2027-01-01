import { isDefined, isError } from '@rnw-community/shared';
import { TelegramApiError } from '@rondo/telegram';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../error/action-failed.error.ts';

import { sqlReason } from './sql-reason.util.ts';

const codeOf = (failure: unknown): string => {
    if (Schema.is(ActionFailedError)(failure)) {
        return `${failure._tag} ${failure.failure.code}`;
    }

    if (Schema.is(TelegramApiError)(failure)) {
        return `${failure._tag} ${failure.method}`;
    }

    if (Predicate.hasProperty(failure, '_tag') && Predicate.isString(failure._tag)) {
        const cause = Predicate.hasProperty(failure, 'cause') ? failure.cause : null;
        const reason = sqlReason(failure);
        if (isDefined(reason)) {
            return `${failure._tag} ${reason._tag} ${reason.cause.code}`;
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
