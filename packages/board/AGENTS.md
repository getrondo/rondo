# @rondo/board

Follow the [root rules](../../AGENTS.md) and [module plan](../../docs/architecture/modules.md). The browser and server share this game engine through `src/index.ts`.

Keep game rules in `game` and offline tap handling in `phone`. Only `phone` may import from the other module. Derive stored and sent shapes from `@rondo/contracts`, the only allowed Rondo dependency. Keep the engine independent of Node, the DOM, Telegram and SQL. Pass time and ID generation in from callers.

From the repository root run

```sh
bun run typecheck --filter=@rondo/board
bun run test --filter=@rondo/board
bun run lint
```
