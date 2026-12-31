import { it, expect } from '@effect/vitest';
import { assertLocal } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

it.effect.each(['postgres://a:b@localhost:5432/x', 'postgres://a:b@127.0.0.1/x'])('allows local rehearsal on %s', url => assertLocal(url));
it.effect.each([
    'postgres://a:b@db.example.com/x',
    'postgres://a:b@localhost.example.com/x',
    'postgres://a:b@localhost/x?host=db.example.com',
    'not a url'
])('refuses rehearsal on %s', url =>
    Effect.gen(function* () {
        const result = yield* Effect.exit(assertLocal(url));
        expect(Exit.isFailure(result)).toBe(true);
    })
);
