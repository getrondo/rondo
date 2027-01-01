import { expect, layer } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { DbService } from '@rondo/db';
import { sql } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';

import { LocalPostgresLayer, raceDatabaseUrl } from '../../src/testing.ts';

layer(LocalPostgresLayer(raceDatabaseUrl), { timeout: 60_000, excludeTestServices: true })('test migration coordinator', it => {
    it.effect.skipIf(isEmptyString(raceDatabaseUrl))('waits longer than a game lock for another migration', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const start = yield* Deferred.make<boolean>();
            const next = yield* Deferred.await(start).pipe(
                Effect.andThen(Layer.build(LocalPostgresLayer(raceDatabaseUrl))),
                Effect.forkChild
            );
            yield* db.transaction(() =>
                Effect.gen(function* () {
                    yield* db.execute(sql`select pg_advisory_xact_lock(hashtext('rondo test migrations'))`);
                    yield* Deferred.succeed(start, true);
                    yield* Effect.sleep('2500 millis');
                    expect(next.pollUnsafe()).toBeUndefined();
                })
            );
            yield* Fiber.join(next);
        })
    );
});
