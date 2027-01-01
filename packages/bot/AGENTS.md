# @rondo/bot

The [root rules](../../AGENTS.md) apply. The `update` module routes incoming messages and callbacks and runs the scheduled jobs. Follow the [module import order](../../docs/architecture/modules.md#packagesbot). Group sends require approval through core. Direct replies go through `PrivateChatService` in `src/@generic/service/private-chat.service.ts`. Cover user-facing failure codes in both uk and ru.

Compose `BotLayer` at the runtime boundary. Resolve `TelegramService` at each write so the update lease can track sends. Keep text and keyboards in pure screen functions. Use the callback codecs in `src/@generic/util/` for parsing and building. Keep old chat buttons readable and every callback within 64 bytes.

From the repository root run

```sh
bun run typecheck --filter=@rondo/bot
bun run test --filter=@rondo/bot
bun run lint
```
