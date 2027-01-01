import { BoardAnswerSchema, BoardRefusalSchema, BoardRequestSchema } from '@rondo/contracts';
import * as Effect from 'effect/Effect';
import * as HttpBody from 'effect/http/HttpBody';
import * as HttpClient from 'effect/http/HttpClient';
import * as Schema from 'effect/Schema';

import { RefusedError } from '../error/refused.error.ts';

const encodeRequest = HttpBody.jsonSchema(BoardRequestSchema);
const decodeAnswer = Schema.decodeUnknownEffect(Schema.fromJsonString(BoardAnswerSchema));
const decodeRefusal = Schema.decodeUnknownEffect(Schema.fromJsonString(BoardRefusalSchema));

const failed = () => RefusedError.make({ code: 'failed' });

export const postBoard = Effect.fn('Web.postBoard')(function* (request: typeof BoardRequestSchema.Type) {
    const body = yield* encodeRequest({ ...request, supportsOutcomes: true }).pipe(Effect.mapError(failed));
    const response = yield* HttpClient.post(`${window.location.origin}/api/game`, { body });

    // A broken stream is still a network failure. Only a complete reply can fail validation.
    const text = yield* response.text;

    if (response.status !== 200) {
        const { code } = yield* decodeRefusal(text).pipe(Effect.mapError(failed));

        return yield* RefusedError.make({ code });
    }

    return yield* decodeAnswer(text).pipe(Effect.mapError(failed));
});
