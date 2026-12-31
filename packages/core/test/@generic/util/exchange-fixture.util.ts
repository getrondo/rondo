import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

// Check both the decoded value and the released representation, including field order for JSON bytes
export const exchangeFixture = Effect.fnUntraced(function* (schema: Schema.ConstraintCodec<unknown>, fixture: unknown) {
    const value = yield* Schema.decodeUnknownEffect(schema)(fixture);
    const wire = yield* Schema.encodeUnknownEffect(schema, { onExcessProperty: 'error' })(value);

    return { value, wire };
});
