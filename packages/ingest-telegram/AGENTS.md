# @rondo/ingest-telegram

The [root rules](../../AGENTS.md) apply. The [module map](../../docs/architecture/modules.md#packagesingest-telegram) describes the import stages. Keep the `ingest`, `rehearse`, `groups` and `approvals` commands in `script/` and shared test fixtures in `test/@generic/`. The package has no external callers.

Keep parsing and planning independent of database access. Hold the community lock from chat validation through bot filtering, planning and loading. Check venue names and live import permissions before opening the write transaction.

Never commit real exports or generated community configs. Rehearse on local Postgres only.

From the repository root run

```sh
bun run typecheck --filter=@rondo/ingest-telegram
bun run test --filter=@rondo/ingest-telegram
bun run lint
```
