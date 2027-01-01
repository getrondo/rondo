import { causeCodes } from '@rondo/core';
import { TelegramApiError } from '@rondo/telegram';
import * as Cause from 'effect/Cause';
import * as Schema from 'effect/Schema';

// Telegram descriptions and SQL errors can contain private chat content
export const failureDetails = (cause: unknown) => {
    const error = Cause.isCause(cause) ? Cause.squash(cause) : cause;
    const codes = causeCodes(cause);
    if (!Schema.is(TelegramApiError)(error)) {
        return { codes };
    }
    const { method, isUncertain, isRateLimited, retryAfterSeconds } = error;
    return { codes, method, isUncertain, isRateLimited, retryAfterSeconds };
};
