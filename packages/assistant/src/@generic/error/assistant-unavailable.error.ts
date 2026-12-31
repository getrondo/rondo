import * as Schema from 'effect/Schema';

export class AssistantUnavailableError extends Schema.TaggedError<AssistantUnavailableError, { readonly brand: unique symbol }>()(
    'AssistantUnavailableError',
    { cause: Schema.Defect() }
) {}
