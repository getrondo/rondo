import { expect, it } from '@effect/vitest';
import { TelegramApiError } from '@rondo/telegram';
import * as Cause from 'effect/Cause';

import { failureDetails } from '../../src/@generic/util/failure-details.util.ts';

it('keeps the Telegram operation and retry details without the private description', () => {
    const error = TelegramApiError.make({
        method: 'sendMessage',
        description: 'Synthetic Sender 87543219',
        isUncertain: false,
        isRateLimited: true,
        retryAfterSeconds: 14
    });
    const details = {
        codes: 'TelegramApiError sendMessage',
        method: 'sendMessage',
        isUncertain: false,
        isRateLimited: true,
        retryAfterSeconds: 14
    };

    expect(failureDetails(Cause.fail(error))).toEqual(details);
    expect(failureDetails(error)).toEqual(details);
    expect(failureDetails(Cause.die(new Error(error.description)))).toEqual({ codes: 'defect Error' });
});
