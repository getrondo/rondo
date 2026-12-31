# @rondo/db

The [root rules](../../AGENTS.md) apply. Drizzle tables are grouped by bounded context. The Db service supplies Postgres and the test layer runs the actual migrations on PGlite. Keep migrations additive and compatible with the previous deployment. Generate SQL and snapshots together. Never edit applied migrations.

From the repository root run

```sh
bun run typecheck --filter=@rondo/db
bun run test --filter=@rondo/db
bun run lint
```
