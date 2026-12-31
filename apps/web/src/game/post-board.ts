import * as Effect from 'effect/Effect';
import * as HttpBody from 'effect/http/HttpBody';
import * as HttpClient from 'effect/http/HttpClient';

export const postBoard = Effect.fn('Web.postBoard')(function* (body: string) {
    const response = yield* HttpClient.post(`${window.location.origin}/api/game`, {
        body: HttpBody.text(body, 'application/json')
    });
    const text = yield* response.text;

    return { status: response.status, text };
});
