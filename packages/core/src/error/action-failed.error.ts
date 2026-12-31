import { ActionFailureSchema } from '@rondo/contracts';
import { TelegramApiError } from '@rondo/telegram/error/telegram-api.error';
import * as Schema from 'effect/Schema';

export class ActionFailedError extends Schema.TaggedError<ActionFailedError, { readonly brand: unique symbol }>()('ActionFailedError', {
    failure: ActionFailureSchema
}) {
    override get message(): string {
        return JSON.stringify(this.failure);
    }
}

export const failureOf = (error: unknown): typeof ActionFailureSchema.Type => {
    if (Schema.is(TelegramApiError)(error)) {
        return error.isUncertain ? { code: 'result_uncertain' } : { code: 'telegram_refused' };
    }

    return Schema.is(ActionFailedError)(error) ? error.failure : { code: 'unexpected' };
};
