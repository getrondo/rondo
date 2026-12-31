# @rondo/db

Follow the [root rules](../../AGENTS.md) and [module order](../../docs/architecture/modules.md#packagesdb). Keep one Drizzle table per file. Declare Postgres enums on their schema object in stored order. Use the contract enum only when it matches the full stored set.

Resolve `DbService` inside the current fiber. Its transactions include calls to other services. Keep the migration command in `script/migrate.ts` and the migration history in `drizzle/`. Keep migrations additive and compatible with the previous deployment. Generate SQL and snapshots together. Never edit applied migrations.

Tests use `@rondo/db/testing`. Each layer loads its own copy of a migrated PGlite database. Concurrent workers may build the same missing dump and publish it by atomic rename. Dumps in `node_modules/.cache/pglite/` are keyed by the PGlite package and Drizzle migration names and SQL hashes. Migration tests start with an empty database.

From the repository root run

```sh
bun run typecheck --filter=@rondo/db
bun run test --filter=@rondo/db
bun run lint
```
