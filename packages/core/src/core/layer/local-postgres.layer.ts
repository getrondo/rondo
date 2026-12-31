// Test files run in parallel against one database, so its migrations take turns
import { DbService } from '@rondo/db';
import { runMigrations } from '@rondo/db/migration';
import { sql } from 'drizzle-orm';
import * as ConfigProvider from 'effect/ConfigProvider';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { assertLocal } from '../../@generic/util/assert-local.util.ts';

import { CoreLayer } from './core.layer.ts';

const migrateInTurn = Effect.gen(function* () {
    const db = yield* DbService;

    yield* db.transaction(() =>
        Effect.gen(function* () {
            yield* db.execute(sql`select pg_advisory_xact_lock(hashtext('rondo test migrations'))`);
            yield* runMigrations();
        })
    );
});

export const LocalPostgresLayer = (databaseUrl: string) =>
    Layer.effectDiscard(assertLocal(databaseUrl).pipe(Effect.andThen(migrateInTurn))).pipe(
        Layer.provideMerge(CoreLayer.pipe(Layer.provideMerge(DbService.layer))),
        Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ DATABASE_URL: databaseUrl, RONDO_OWNER_TG_USER_IDS: '42' })))
    );
