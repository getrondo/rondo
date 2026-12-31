import { migrate } from 'drizzle-orm/effect-postgres/migrator';
import * as Effect from 'effect/Effect';

import { migrationsFolder } from '../constant/migrations-folder.constant.ts';
import { DbService } from '../service/db.service.ts';

export const runMigrations = Effect.fn('DbService.runMigrations')(function* () {
    const db = yield* DbService;
    yield* migrate(db, { migrationsFolder, migrationsSchema: 'drizzle', migrationsTable: 'migrations' });
});
