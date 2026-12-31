# @rondo/ingest-telegram

The [root rules](../../AGENTS.md) apply. Parsers extract history, planners prepare changes and loaders write them in transactions. Keep the import, approval, group and rehearsal CLIs at the edge. Never commit real exports or generated community configs. Rehearse on local Postgres only.

From the repository root run

```sh
bun run typecheck --filter=@rondo/ingest-telegram
bun run test --filter=@rondo/ingest-telegram
bun run lint
```
