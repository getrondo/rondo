import { TelegramApiError } from '@rondo/telegram';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../error/action-failed.error.ts';

import type { ActionFailureSchema } from '@rondo/contracts';

export const failureOf = (error: unknown): typeof ActionFailureSchema.Type => {
    if (Schema.is(TelegramApiError)(error)) {
        return error.isUncertain ? { code: 'result_uncertain' } : { code: 'telegram_refused' };
    }

    return Schema.is(ActionFailedError)(error) ? error.failure : { code: 'unexpected' };
};
