import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

class RequestReadError extends Schema.TaggedError<RequestReadError, { readonly brand: unique symbol }>()('RequestReadError', {
    cause: Schema.Defect()
}) {}

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

export const readJson = Effect.fn('Web.readJson')(function* (request: Request) {
    const text = yield* Effect.tryPromise({
        try: () => request.text(),
        catch: cause => RequestReadError.make({ cause })
    });

    return Option.getOrNull(decodeJson(text));
});
