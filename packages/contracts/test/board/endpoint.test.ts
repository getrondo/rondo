import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Function from 'effect/Function';
import * as HttpApi from 'effect/http-api/HttpApi';
import * as HttpApiGroup from 'effect/http-api/HttpApiGroup';
import * as HttpApiSchema from 'effect/http-api/HttpApiSchema';
import * as Schema from 'effect/Schema';

import { BoardEndpoint, BoardRefusalSchema } from '../../src/index.ts';

const api = HttpApi.make('test').add(HttpApiGroup.make('game').add(BoardEndpoint));

it.effect('pins the board method, path, success and all four refusal statuses', () =>
    Effect.sync(() => {
        expect(BoardEndpoint.method).toBe('POST');
        expect(BoardEndpoint.path).toBe('/api/game');
        const responses = new Map<number, boolean>();
        HttpApi.reflect(api, {
            onGroup: Function.constVoid,
            onEndpoint: ({ successes, errors }) => {
                for (const [status, [body]] of [...successes, ...errors]) {
                    responses.set(status, HttpApiSchema.isNoContent(body.ast));
                }
            }
        });
        expect([...responses]).toStrictEqual([
            [200, false],
            [400, false],
            [401, false],
            [409, false],
            [500, true]
        ]);
    })
);

it.effect.each([
    { status: 400, code: 'malformed' },
    { status: 401, code: 'open_again' },
    { status: 409, code: 'not_a_player' },
    { status: 409, code: 'game_exists' }
])('sends only $code on HTTP $status', ({ status, code }) =>
    Effect.gen(function* () {
        const body = JSON.stringify({ code });
        const schema = Schema.fromJsonString(BoardRefusalSchema);
        const decoded = yield* Schema.decodeEffect(schema)(body);
        const encoded = yield* Schema.encodeEffect(schema)(decoded);
        expect(encoded).toBe(body);
        expect(decoded).toStrictEqual({ code });
        const matching: number[] = [];
        HttpApi.reflect(api, {
            onGroup: Function.constVoid,
            onEndpoint: ({ errors }) => {
                for (const [candidate, schemas] of errors) {
                    if (schemas.some(member => !HttpApiSchema.isNoContent(member.ast) && Schema.is(member)(decoded))) {
                        matching.push(candidate);
                    }
                }
            }
        });
        expect(matching).toStrictEqual([status]);
        const legacy = yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({ code: Schema.String })))(encoded);
        expect(legacy).toStrictEqual({ code });
    })
);

it.effect('rejects unknown codes, empty bodies and internal failure parameters on writes', () =>
    Effect.gen(function* () {
        expect(Schema.is(BoardRefusalSchema)({ code: 'unknown' })).toBe(false);
        expect(Schema.is(BoardRefusalSchema)(null)).toBe(false);
        const write = Schema.encodeUnknownEffect(BoardRefusalSchema, { onExcessProperty: 'error' });
        const rejected = yield* Effect.isFailure(write({ code: 'game_exists', sessionId: 'private' }));
        expect(rejected).toBe(true);
    })
);
