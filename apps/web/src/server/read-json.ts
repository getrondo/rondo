import 'server-only';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

export const readJson = Effect.fn('Web.readJson')(function* (request: Request) {
    const text = yield* Effect.tryPromise(async () => await request.text());

    return Option.getOrNull(decodeJson(text));
});
