import * as Schema from 'effect/Schema';

export class InvalidInitDataError extends Schema.TaggedError<InvalidInitDataError, { readonly brand: unique symbol }>()(
    'InvalidInitDataError',
    {
        reason: Schema.Literals(['malformed', 'forged', 'expired'])
    }
) {}
