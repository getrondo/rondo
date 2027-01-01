# Rondo

Rondo is a Telegram bot for football communities: it records games, rosters, results and ratings, starting from an import of an existing Telegram group export.

**Issue workflow: follow `~/.agent-config/agent-protocol.md`.**

`AGENTS.md` is the canonical instruction entrypoint. `CLAUDE.md` is a symlink to it. `.agents/skills/` holds supporting skills, not competing instructions.

Prefer the simplest solution that satisfies the goal and fits the existing code. A class, service, registry or config exists only when it removes real complexity.

## Load on demand

| When you are working on                                                                                        | Read                                             |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| any logic: services, repositories, errors, validation, logging, time, concurrency, database access, unit tests | `.agents/skills/effect/SKILL.md`                 |
| the Effect v4 API surface (`Context.Service`, `Schema`, `Layer`, `Effect.fn`)                                  | `node_modules/effect/AGENTS.md`                  |
| setting up Effect in a new workspace | `.agents/skills/effect-ts/SKILL.md` |
| the AI assistant, models, tools (Vercel AI SDK) | `.agents/skills/ai-sdk/SKILL.md` |
| Neon: connections, branches, compute cost (connection strings only through `isec`, never `.env`) | `.agents/skills/neon-postgres/SKILL.md` |
| SQL, indexes, locks, query cost | `.agents/skills/supabase-postgres-best-practices/SKILL.md` |
| turbo.json, pipelines, caching | `.agents/skills/turborepo/SKILL.md` |
| any screen in `apps/web`: look, layout, type, motion | `docs/brand/BRAND.md`, then `.agents/skills/frontend-design`, `apple-design`, `emil-design-eng`, `design-taste-frontend` and `hallmark` |
| building or reviewing an animation | `.agents/skills/animate/SKILL.md`, `.agents/skills/review-animations/SKILL.md` |
| React and interface code review | `.agents/skills/vercel-react-best-practices/SKILL.md`, `.agents/skills/web-design-guidelines/SKILL.md` |
| migrating leftover Effect v3 code                                                                              | `.agents/skills/effect-v3-to-v4/SKILL.md`        |
| the schema, a migration, or a new bounded context                                                              | `docs/architecture/data-model.md` and `docs/adr` |
| a product or scope question                                                                                    | `docs/vision.md` and `docs/epics`                |
| anything in a workspace | that workspace’s `AGENTS.md` |
| lint rules or compiler flags | [Lint audit](docs/lint-rejected-rules.md) |
| workflows and deployment | [Deploy runbook](docs/runbooks/deploy-bot.md) |

## Migration

**New files follow this standard now.** Migrate existing code one workspace at a time, beginning with contracts. Keep SQL, stored data, wire values and user behaviour intact. Separate moves with import changes from changes to logic. Keep the existing 140-column, four-space formatting until a dedicated formatting change.

The last two overrides in `.oxlintrc.json` cover old layout and naming by workspace, then old imports by file. Only remove entries. Never extend them, even to cover a new file in an old package. Remove each workspace and its file exceptions when it moves. The [audit](docs/lint-rejected-rules.md) lists the other exceptions to remove. A package-wide exemption makes review responsible for new files in that package.

## Workspaces

| Workspace | Responsibility | Allowed Rondo dependencies |
| --- | --- | --- |
| `apps/web` | Next.js routes, game board and runtime | contracts, board, assistant, bot, core, db, telegram |
| `packages/assistant` | AI Gateway, prompts and tools | contracts, core, db, telegram |
| `packages/board` | Game rules, standings and offline phone state | contracts |
| `packages/bot` | Telegram updates, menus and jobs | contracts, board, assistant, core, db, telegram |
| `packages/contracts` | Shared schemas, enums and board API | none |
| `packages/core` | Community rules, sessions, identity, rosters and results | contracts, board, db, telegram |
| `packages/db` | Drizzle tables, migrations and Postgres layers | contracts |
| `packages/ingest-telegram` | History import, rehearsal and approvals | contracts, core, db |
| `packages/telegram` | grammY client, webhooks and Mini App verification | contracts |
| `packages/lint` | Architecture and Rondo lint rules | contracts |

The [module plan](docs/architecture/modules.md) names every module, its import order and the steps of the move. `packages/contracts` is the sole home of boundary shapes, including network, storage and export formats. Declare each shape once with Effect Schema and derive types with `typeof GameSchema.Type`, `Pick` or `Omit`. Keep old readers compatible. Stored codes are append-only. Drizzle still owns physical tables and inferred database rows.

Use package names and declared entry points across workspaces. Source imports only runtime dependencies. Replace legacy wildcard exports with explicit exports from `src/index.ts` during migration. Only package entries may re-export, and never with `export *`. New applications have matching `apps/<name>-app` and `@rondo/<name>-app` names. Root scripts live in `scripts/`, CI in `.github/` and decisions in GitHub Issues and [ADRs](docs/adr).

## Layout

- Use `src/<module>/<kind>/<name>.<kind>.ts` and `.tsx` for JSX. Tests mirror that capability as `test/<module>/<name>.test.ts`. Shared test kit belongs under `test/@generic/<kind>/`.
- Name a module for one capability. Never nest modules. `@generic` is shared by multiple modules and may only import itself and packages. A sibling’s repository is private. Call its service instead.
- Only entry points and routes import root modules (`update` in bot, `server` in web and `plugin` in lint). Next.js routes under `apps/web/src/app`, public assets, configs and package entry files stay thin. CLI mains move to the workspace’s `script/` directory. Test helpers use the explicit `./testing` entry in `src/testing.ts`.
- Use relative imports with real endings such as `../schema/game.schema.ts`. No aliases. Use literal dynamic imports.

### Names

Use full words and kebab-case paths. Each file has one named export matching its name. Defaults are reserved for framework and loader requirements. The first row’s exports end in the PascalCase kind, e.g. `GameCreateSchema` in `schema/game.create-schema.ts`. Keep related schema variants together. Change this list and `settings.architecture.kinds` together.

| Kinds | Contents |
| --- | --- |
| `schema`, `type`, `interface`, `enum`, `error`, `service`, `repository`, `layer` | Schema, derived type, internal shape, named values, typed failure, business operations, SQL or dependency wiring |
| `constant`, `util`, `type-guard`, `mapper` | One value, pure helper, guard or conversion |
| `handler`, `provider`, `runtime`, `task`, `prompt` | Update handler, external adapter, runtime, scheduled job or AI prompt |
| `table` | One Drizzle table. Postgres schemas and enums use `constant`. |
| `endpoint` | One HTTP API endpoint |
| `hook`, `component`, `screen`, `rule` | React hook, component, pure bot screen or page body, lint rule |

## Code

- No `any`, non-null assertions, type assertions except `as const`, `@ts-ignore`, `@ts-expect-error` or inline suppressions. Narrow or decode unknown inputs. Never disable a rule without explicit approval. Record approved exceptions narrowly in config and in the audit.
- Use TypeScript string enums with stable `snake_case` values and `Schema.Enum(GameStatusEnum)` for named sets. No `const enum` or namespaces. Handle tagged unions exhaustively.
- Interface fields are `readonly`. Keep one-file types private. Use interfaces for internal objects and types for unions and derived shapes. Inline single-consumer utilities, wrappers and single-field options.
- Brace every control-flow body. Avoid nested ternaries. Comments explain only a rule, order or risk. Keep files under 300 lines and functions under 80. Tests may reach 500 lines. Tests, services, repositories, handlers and layers have no function limit.

## Effect

- Use pinned Effect v4 for application logic, with subpath imports such as `effect/Effect`. Keep pure functions plain. Services and repositories are `Context.Service` classes with `make` and `static readonly layer`. Resolve dependencies at the top of `make`. Use `@rondo/<workspace>/<ClassName>` as the id. Callers `yield*` the tag. Compose layers once at the edge.
- Name reusable effects with `Effect.fn('Service.method')`. Only entry points run effects. No async functions, promises, timers, try/catch or throws in application logic. Wrap foreign calls with typed `Effect.tryPromise` or `Effect.try` at the boundary.
- Use `Schema.TaggedError` for expected failures and defects for bugs. Refused actions carry `ActionFailedError` codes and parameters, with bot copy in uk and ru. Log once at the edge through Effect, never `console`. Keep personal data out of spans and logs.
- Decode with `Schema.decodeUnknownEffect`. No Zod. Use branded IDs, `Option` for missing values, `Config` and `Redacted` for configuration. Only Drizzle config and the pre-test race switch read `process.env` directly in application workspaces.
- Use `Schedule`, `Clock`, `DateTime`, `Semaphore`, scoped fibers and `Effect.acquireRelease`. Never retry Telegram writes of unknown outcome. Use `ChatService.write` for group sends and private chat helpers for direct replies.
- Database operations use Drizzle over `drizzle-orm/effect-postgres` and `@effect/sql-pg` and return effects. Generate migrations with `bun run db:generate`, commit SQL and snapshots, then run `bun run db:check`. Never edit a released migration.

## Tests and checks

Use `@effect/vitest` and `it.effect`, `it.effect.each`, shared layers and `TestClock` for Effect code. Swap layers, never mock modules or focus tests. Test SQL against PGlite from `@rondo/db/testing`. Effect test scripts set `CI=false` because Bun rejects the adapter’s access to `it.only` in CI. Plain tooling uses `bun:test`. Use synthetic data and exercise failures and interruptions.

Use Bun 1.5.0 and the Node version in `.nvmrc`. `bun install` installs the hooks. Run checks only through root scripts and use Turbo filters for one workspace. Before pushing run `bun run format`, `bun run typecheck`, `bun run lint` and the affected tests once. Hooks check staged files and commit messages, then types, `bun run deadcode` and `bun run cpd` on push. CI runs `bun run format:check`, all tests, migrations, `bun run test:race` with Postgres and `bun run build`. Local Postgres starts with `bun run db:up` on port 54329. Run `bun run db:migrate` against the designated local database.

## Commits, PRs and releases

Use a dedicated `type/kebab-slug` branch. Never bypass hooks or push directly to main, production or release tags. Conventional commits and PR titles use a lowercase imperative subject, e.g. `fix(bot): preserve game dates`. Use a workspace scope or omit it across workspaces. Mark breaking changes and document migration. CI validates every commit, the title and the [PR template](.github/pull_request_template.md).

- **Linked issues and decisions** needs one standalone `Closes #123` per completed issue. Use `Refs #456` for related work.
- **Release notes** has one publishable line.
- **Verification** lists commands, results, tested scope and gaps.
- **Remaining risks and rollout** covers deployment and rollback.
- **Council review** records reviewers, findings, fixes and reviewed SHA. Open a draft. Before marking ready, end that section with the actual verdict in the form `Final judge: ship 9.5/10 at abc1234`, at least 8.5 and seven characters of the current head SHA.

Require `lint-title` and `Required CI` before squash merge. The owner dispatches Prepare release and merges the resulting release PR. Only that release can advance production after verification. See the [runbook](docs/runbooks/deploy-bot.md). Never hand-edit generated versions or move a tag. Production writes require explicit approval.

## Privacy

Never log, paste into an issue or commit names, Telegram IDs, raw exports, community configs, squad tags or real fixtures. Keep them outside the repo. `data/`, `exports/` and `ChatExport*/` are ignored. Never force-add ignored files. Keep secrets in Infisical and pass them only through the environment. Never commit scratch files.
