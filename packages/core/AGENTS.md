# @rondo/core

The [root rules](../../AGENTS.md) apply. Community, identity, signup, session, roster and result rules live here. Keep imports independent of the Telegram history importer. Send group messages through `ChatService.write` in `src/chat/service/chat.service.ts` with approval. Keep the erase CLI at the edge.

From the repository root run

```sh
bun run typecheck --filter=@rondo/core
bun run test --filter=@rondo/core
bun run lint
```
