# @rondo/telegram

Follow the [root rules](../../AGENTS.md) and [module plan](../../docs/architecture/modules.md). Keep `client`, `webhook` and `mini-app` independent. Export application code through `src/index.ts` and test helpers through `src/testing.ts`. Register the webhook from `script/set-webhook.ts`.

`TelegramService` owns grammY and retries. Distinguish an explicit refusal from an unknown send outcome. Never retry the latter. Keep recorded calls, failures and message counters local to each test.

From the repository root run

```sh
bun run typecheck --filter=@rondo/telegram
bun run test --filter=@rondo/telegram
bun run lint
```
