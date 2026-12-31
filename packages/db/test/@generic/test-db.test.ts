import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, it } from '@effect/vitest';
import { sql } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { migrationsFolder } from '../../src/@generic/constant/migrations-folder.constant.ts';
import { snapshotDbLayer } from '../../src/@generic/layer/snapshot-db.layer.ts';
import { community, DbService } from '../../src/index.ts';

it.effect('publishes one snapshot from concurrent cold starts and isolates writes in each migrated database', () =>
    Effect.gen(function* () {
        const cache = yield* Effect.acquireRelease(
            Effect.sync(() => mkdtempSync(join(tmpdir(), 'rondo-snapshot-'))),
            path => Effect.sync(() => rmSync(path, { recursive: true }))
        );
        writeFileSync(join(cache, 'obsolete.tar'), 'old');
        const abandoned = join(cache, 'build-abandoned');
        mkdirSync(abandoned);
        utimesSync(abandoned, 1, 1);

        const seed = Effect.gen(function* () {
            const db = yield* DbService;
            yield* db.insert(community).values({ slug: 'isolated', name: 'Isolated' });
            const { rows } = yield* db.execute(sql`select name, hash from drizzle.migrations order by id`);

            return rows;
        });
        const expected = readMigrationFiles({ migrationsFolder }).map(({ name, hash }) => ({ name, hash }));
        const build = Layer.build(snapshotDbLayer(cache));
        const [first, second] = yield* Effect.all([build, build], { concurrency: 2 });
        const firstRows = yield* Effect.provideContext(seed, first);
        const secondRows = yield* Effect.provideContext(seed, second);

        expect(firstRows).toEqual(expected);
        expect(secondRows).toEqual(expected);
        expect(readdirSync(cache)).toEqual([expect.stringMatching(/^[a-f0-9]{64}\.tar$/u)]);
    })
);
