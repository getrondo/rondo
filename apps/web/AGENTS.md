# @rondo/web

The [root rules](../../AGENTS.md) apply. Next.js hosts the game board and the Telegram and cron routes. Keep route handlers in `src/app` thin. The `server` root owns runtime wiring. Game UI stays in `game` and must never import server secrets. Keep `tsconfig.effect.json` because the Next plugin replaces inherited plugins. CI builds this app and the package suites test its domain logic.

From the repository root run

```sh
bun run typecheck --filter=@rondo/web
bun run test --filter=@rondo/web
bun run lint
```
