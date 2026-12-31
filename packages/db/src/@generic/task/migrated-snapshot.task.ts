import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { readMigrationFiles } from 'drizzle-orm/migrator';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Predicate from 'effect/Predicate';

import { migrationsFolder } from '../constant/migrations-folder.constant.ts';
import { pgliteLayer } from '../layer/pglite.layer.ts';
import { openPglite } from '../provider/open-pglite.provider.ts';

import { runMigrations } from './run-migrations.task.ts';

export const migratedSnapshot = Effect.fn('TestDb.migratedSnapshot')(function* (cache: string) {
    const engine = new URL('../package.json', import.meta.resolve('@electric-sql/pglite'));
    const migrations = readMigrationFiles({ migrationsFolder }).map(({ name, hash }) => [name, hash]);
    const key = createHash('sha256').update(readFileSync(engine)).update(JSON.stringify(migrations)).digest('hex');
    const file = join(cache, `${key}.tar`);

    // Open directly: another process can prune a previous snapshot between a check and a read
    const cached = yield* Effect.try({
        try: () => new Blob([readFileSync(file)]),
        catch: error => new Cause.UnknownError(error, 'Failed to read the PGlite snapshot')
    }).pipe(
        Effect.catch(({ cause }) =>
            Predicate.hasProperty(cause, 'code') && cause.code === 'ENOENT' ? Effect.succeed(null) : Effect.die(cause)
        )
    );
    if (cached) {
        return cached;
    }

    const db = yield* openPglite();
    // Release the pool and socket before dumping the data directory
    yield* Layer.effectDiscard(runMigrations()).pipe(Layer.provide(pgliteLayer(db)), Layer.build, Effect.scoped);
    const dump = yield* Effect.promise(() => db.dumpDataDir('none'));
    const bytes = yield* Effect.promise(() => dump.arrayBuffer());
    mkdirSync(cache, { recursive: true });
    const folder = yield* Effect.acquireRelease(
        Effect.sync(() => mkdtempSync(join(cache, 'build-'))),
        path => Effect.sync(() => rmSync(path, { recursive: true, force: true }))
    );

    // Cold workers may race to publish, but each rename exposes a complete dump
    const temporary = join(folder, 'snapshot.tar');
    writeFileSync(temporary, new Uint8Array(bytes));
    renameSync(temporary, file);

    const yesterday = statSync(folder).mtimeMs - 86_400_000;
    for (const name of readdirSync(cache)) {
        const path = join(cache, name);
        if (name.endsWith('.tar') && path !== file) {
            rmSync(path, { force: true });
        } else if (name.startsWith('build-') && (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? yesterday) < yesterday) {
            rmSync(path, { recursive: true, force: true });
        }
    }

    return dump;
}, Effect.scoped);
