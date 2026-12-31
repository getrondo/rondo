import { ActionFailureSchema } from '@rondo/contracts';
import * as Schema from 'effect/Schema';

export class ActionFailedError extends Schema.TaggedError<ActionFailedError, { readonly brand: unique symbol }>()('ActionFailedError', {
    failure: ActionFailureSchema
}) {
    override get message(): string {
        return JSON.stringify(this.failure);
    }
}
