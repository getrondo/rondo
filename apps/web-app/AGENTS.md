# @rondo/web-app

The [root rules](../../AGENTS.md) apply. Next.js hosts the game board and the Telegram and cron routes. Keep route handlers in `src/app` thin. The `server` root owns runtime wiring. The board screen and offline store live in `board`. Client code in `landing`, `board`, `match`, `record`, `team` and `@generic` may import only board and contracts from Rondo. Keep `tsconfig.effect.json` because the Next plugin replaces inherited plugins. CI builds this app and the package suites test its domain logic.

From the repository root run

```sh
bun run typecheck --filter=@rondo/web-app
bun run test --filter=@rondo/web-app
bun run lint
```
