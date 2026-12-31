# @rondo/bot

The [root rules](../../AGENTS.md) apply. The update router dispatches handlers, menus and background jobs. Group sends require approval through core. Direct replies go through `src/context/private-chat.ts`. Cover user-facing failure codes in both uk and ru.

From the repository root run

```sh
bun run typecheck --filter=@rondo/bot
bun run test --filter=@rondo/bot
bun run lint
```
