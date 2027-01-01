import * as Schema from 'effect/Schema';

export class RefusedError extends Schema.TaggedError<RefusedError, { readonly brand: unique symbol }>()('RefusedError', {
    code: Schema.String
}) {}
