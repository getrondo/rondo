import * as PgClient from '@effect/sql-pg/PgClient';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';

import { DbService } from '../service/db.service.ts';

import type { PGlite } from '@electric-sql/pglite';

export const pgliteLayer = (db: PGlite) =>
    Layer.unwrap(
        Effect.gen(function* () {
            const server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' });
            yield* Effect.acquireRelease(
                Effect.promise(() => server.start()),
                () => Effect.promise(() => server.stop())
            );
            const client = PgClient.layer({
                url: Redacted.make(`postgres://postgres@${server.getServerConn()}/postgres`),
                maxConnections: 1,
                // PGlite takes one connection: a pool that drops the idle one (test clocks jump) cannot reconnect in time
                idleTimeout: 'Infinity'
            });

            return DbService.layerWithoutClient.pipe(Layer.provide(client));
        })
    );
