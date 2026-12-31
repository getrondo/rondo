import * as Effect from 'effect/Effect';

import { DbService } from '../src/@generic/service/db.service.ts';
import { runMigrations } from '../src/migration.ts';

await Effect.runPromise(runMigrations().pipe(Effect.provide(DbService.layer)));
