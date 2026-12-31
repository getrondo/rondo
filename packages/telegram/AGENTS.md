# @rondo/telegram

The [root rules](../../AGENTS.md) apply. The Telegram service owns grammY and retries. The webhook module verifies secrets and the test layer records synthetic calls. Distinguish an explicit refusal from an unknown send outcome. Never retry the latter.

From the repository root run

```sh
bun run typecheck --filter=@rondo/telegram
bun run test --filter=@rondo/telegram
bun run lint
```
