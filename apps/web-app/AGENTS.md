# @rondo/web-app

The [root rules](../../AGENTS.md) apply. Next.js hosts the game board and the Telegram and cron routes. Keep route handlers in `src/app` thin. The `server` root owns runtime wiring. The board screen and offline store live in `board`. Client code in `landing`, `board`, `match`, `record`, `team` and `@generic` may import only board and contracts from Rondo. Keep `tsconfig.effect.json` because the Next plugin replaces inherited plugins. CI builds this app and the package suites test its domain logic.

From the repository root run

```sh
bun run typecheck --filter=@rondo/web-app
bun run test --filter=@rondo/web-app
bun run lint
```

## Landing languages

Ukrainian stays at `/`. The `[lang]` layout renders English and German with the document language set before hydration. The Telegram board at `/game` still uses its launch locale.

Use Lingui macros for landing UI. Run `bun run --filter @rondo/web-app i18n:extract` from the root, translate the changed entries in both catalogs, then run `bun run --filter @rondo/web-app i18n:compile`. Commit the PO and generated TypeScript files. The server sends only the selected client messages. FAQ and search metadata share the same typed content used by discovery routes.

| Locale | Register | Search phrase | Waiting list | Scoreboard | Rotation | Correction |
| --- | --- | --- | --- | --- | --- | --- |
| uk | Informal ти | Telegram-бот для футболу | резерв | табло | Далі | Скасувати гол |
| en | Conversational British English | football organiser for Telegram | waiting list | scoreboard | Up next | Undo goal |
| de | Informal du, Austrian German | Fußball mit Telegram organisieren | Warteliste | Anzeigetafel | Als Nächstes | Tor zurücknehmen |

Keep hero and chapter headings within two lines at 390 px, page titles within 60 characters and descriptions within 160. Use the bot and board labels verbatim when explaining a tap.
