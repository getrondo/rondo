# Modules and contracts

The target of the move in epic #125. Layout rules, kinds and names are in the root [AGENTS.md](../../AGENTS.md). This page says which modules exist, what each takes from today's folders, and in which order they may import each other. A module moves with its tests. When a workspace has moved, its section here describes the code and its "takes" column goes.

## Decisions

1. **Functions become services by capability, not by file.** An effectful function becomes a method of the `Context.Service` class that owns its module's topic. Pure functions stay functions in `util` or `mapper`.
2. **A service per topic, a repository per aggregate.** A module gets a repository only when its SQL is not part of what other modules ask for. A thin service that only forwards to a repository is not written.
3. **`DbService` stays one service.** A transaction lives in the fiber, so nested calls of other services join it. No method keeps a connection in `make`, and nothing forks inside a transaction.
4. **Generic callbacks stay on methods.** `PostDeliveryService.posts(kind, render)` and `PollService.publish(input)` keep `Requirements` on the method, never on the layer.
5. **`ChangedLists` stays a `Context.Reference`** in `post`. It belongs to one request, so it is not service state. List edits are sent only after the outer commit.
6. **Shared subqueries are utils of the module that owns the table**: `latestVotes` in `post`, `primaryAccount` in `person`. They take `db`, return a builder and run nothing.
7. **Kinds added to the list:** `table` (one Drizzle table; Postgres schemas and enums are `constant`), `screen` (one bot screen or page body), `store` (browser state), `endpoint`, `group` and `api` (contracts), `script` stays an entry folder. The PR that first needs a kind adds it to `AGENTS.md` and the lint setting.
8. **Every file with one export, except** contracts of one tagged union: `ActionSchema` and `EntryBodySchema` keep their unexported members beside them.
9. **The order of enum values is stored in Postgres.** Each enum stays on its `pgSchema` object, `scheduling.enum('session_status', SessionStatusEnum)`, which accepts a TypeScript enum. The standalone `pgEnum` would lose the schema. The proof after each move is that `bun run db:generate` writes nothing, which CI already checks.
10. **An app enum may be smaller than the stored one.** `LocaleEnum` is `uk`, `en` and `de`, the languages with texts. `packages/db` keeps its own stored set (`uk, ru, en, de`). A schema that accepts only some members uses `Schema.Literals` with that subset, for example `ChatPurposeEnum.MAIN` and `ChatPurposeEnum.OTHER` in group files.

## Order of the work

One pull request each. Each one also updates the callers and the runtime that composes the layers.

| Step | Content | What else it brings |
| --- | --- | --- |
| 1 | `packages/contracts`: shapes, enums, the board API | Fixtures of every stored and sent shape, written against the old code first. A phone state that cannot be read is kept |
| 2 | `packages/board`: the pure game engine | The browser can no longer reach SQL or Telegram code |
| 3 | `packages/telegram` | A recorder per test, no type assertions |
| 4 | `packages/db` | A ready test database instead of a migration per test. The glob in `drizzle.config.ts` moves too |
| 5–8 | `packages/core`: layers 1–4, 5–6, 7–8, 9–10 | Stored JSON that cannot be read is logged, unions are exhaustive, times come from the Effect clock |
| 9 | `packages/ingest-telegram` | |
| 10 | `packages/assistant` | Checked tool inputs, typed errors, cancelled tool calls |
| 11 | `packages/bot` | One load per tap in the teams editor |
| 12 | `apps/web-app` | Typed client, first tests for routes and the offline store |
| 13 | Branded ids and enum members (done) | Swapped ids and raw strings passed as enum members no longer compile |

- **First move, then change.** The first commits only move files and change imports. Behaviour changes follow in their own commits, each with a test. SQL, stored values, callback data and links stay byte-identical.
- **Enum members follow branded ids.** Drizzle columns use the schema enum directly. Decode external codes at the boundary with `Schema.Enum` and keep members in comparisons, writes, parameters and records. Keep literal tags on discriminated unions. Tests assert stored and sent values as text.
- **Step 12 changes the Vercel root folder**, which previews and production share. No other pull request is open during the step. The setting changes just before its preview runs, and the release follows right after the merge, before step 13. Rolling back means the old folder setting and the previous deployment. The runbook gets both.

## packages/contracts

Depends on `effect` only, uses no Node or browser feature and sets `"sideEffects": false`. Every other workspace may import it. `src/index.ts` exports the contracts. Tests share synthetic id decoders through `@rondo/contracts/testing`.

Use the type derived from the schema, such as `PersonIdType` from `typeof PersonIdSchema.Type`. Decode incoming ids once in the enclosing contract or callback parser. A brand distinguishes domains in TypeScript. Keep existing UUID checks at the boundaries that already require them, including board writes and model tools. Older stored strings still round-trip.

| Module | Shapes | Boundary |
| --- | --- | --- |
| `@generic` | `LocaleEnum` with `resolveLocale` (missing or russian → uk, other unsupported codes → en), `CalendarDateSchema`, `ClockTimeSchema` | all |
| `person` | `PersonIdSchema`, `AliasIdSchema`, `MiniAppUserSchema`, `RecordSourceEnum`, `RankingEnum`, membership and alias enums | database, tools, launch data |
| `community` | `CommunityIdSchema`, `ActivityIdSchema`, `ChatPurposeEnum`, `CommunitySettingsSchema` with the parts `ingest`, `groups`, `teams`, `poll`, `GroupsFileSchema` | `org.community.settings`, operator files |
| `session` | `SessionIdSchema`, `SignupIdSchema`, `SessionStatusEnum`, `CancelReasonEnum`, `SportEnum`, `SignupStatusEnum`, `SignupRoleEnum`, `DrawRuleEnum`, `PollChoiceEnum`, `VoteChoiceEnum`, `PollOptionsSchema` | database, tools, `comms.telegram_poll.options` |
| `venue` | `VenueIdSchema`, `VenueKindEnum`, `VenueDetailsSchema` | database, tools |
| `action` | `ActionSchema`, `ClosesSchema`, `ActionResultSchema`, `ActionFailureSchema` | `comms.pending_action`, HTTP refusals |
| `team` | `DraftStateSchema`, `PasteSchema`, `BadgeColourEnum` | `play.team_draft.state` |
| `dialog` | `DraftSchema`, one union of all open screens, `AwaitingEnum` | `comms.admin_state` |
| `record` | `EntryBodySchema` | `play.game_entry.body` |
| `board` | `BoardRequestSchema`, `BoardViewSchema`, `BoardAnswerSchema`, `BoardRefusalSchema`, `PhoneSchema`, `BoardEndpoint` | `POST /api/game`, `localStorage` |
| `link` | `GameLinkSchema`, with the short id as an opaque string | `?startapp=` and `/game?g=` |
| `snapshot` | one schema each for a user file, a message line and a vote line | our own history export files |
| `approval` | `ApprovalRowSchema`, `GameDecisionRowSchema` | operator files |

### Stored data that is not what the code writes today

- **Decided actions are stripped after 30 days** to `_tag`, `chatId`, `topicId`, `sessionId` and `closes`, and an erased person leaves `{}`. Only `ClosesSchema` and SQL read them afterwards. `ActionSchema` stays strict, so a stripped action can never run.
- **A cleared admin state is `{}`** and already expired, so no reader sees it. The topic draft has no `flow`. `action` and `paste` inside a draft stay `Unknown` and are decoded on their own, so one bad part does not close the whole screen.
- **Old polls have the options `in, gk, out`**, new ones `in, out`. The order gives a vote its meaning, so options are always read from the row. An unknown option keeps today's fallback, and a withdrawn vote stays different from «no».
- **`poll` settings may be missing or null** and then mean the default template. Only a malformed template fails with `poll_template_invalid`.

### Rules

- **Each part of the settings is decoded alone** (`Struct.pick`), so one bad part does not take away the others.
- **Rows are decoded leniently and written strictly.** A new field is optional. A value never changes its meaning.
- **Fixtures go both ways.** Synthetic rows, saved phones, links and files made by the released version are read by the new code, and the other way round. They include taps not yet sent, null fields and every refusal (400, 401 and 409 with `{code}`, 500 empty). The poll settings have three: missing, null and malformed.
- **A saved phone that cannot be read is never lost.** The reader tells an absent key from an unreadable one and moves the unreadable value to a second key before anything writes or cleans up. That key does not start with `rondo-board:`, because the released clean-up deletes what it cannot read there. This comes with step 1, before any reader changes, and is tested for the open game and for other games with taps not yet sent.
- **The proof on real data** decodes every row of a restored copy of production, and counts stripped and cleared rows separately. Only counts leave that copy.
- **The check that two export folders differ** uses `node:path` in the importer's `OperatorFileService`. The check for unique chat ids stays in the schema.
- **Not here:** callback data and the short id codec (only the bot uses them), Telegram's update and export formats (foreign, with one reader each), rows of raw SQL (local to their query), free-form audit diffs and enums used by one table only (`packages/db`), facts read from messages (`message` in core).
- **AI tool inputs** stay in `packages/assistant` and derive from `ActionSchema` members and the ids above.
- `POST /api/telegram` and the cron routes have no client of ours, so they are not part of the API declaration.

## packages/board

The rules of a recorded game as pure functions. The phone and the server must agree on them, so both import this package. It depends on `@rondo/contracts` and `@rnw-community/shared`, and `packageDirections` keeps SQL and grammY out.

| Module | Responsibility | May import |
| --- | --- | --- |
| `game` | Fold the record, rotate teams, rank standings and list entries newest first | — |
| `phone` | Apply taps, manage pitch clocks and merge offline entries with the server record | `game` |

## packages/db

One Drizzle table per `table` file. Postgres schemas and enum declarations are constants. Each module may import earlier rows only.

| Module | Responsibility |
| --- | --- |
| `@generic` | `DbService` with `withCommunityLock`, migrations and column helpers |
| `person` | `identity` people, accounts and aliases |
| `community` | `org` communities, activities, chats, membership and roles |
| `venue` | `venue` places, fields and bookings |
| `session` | `scheduling` games, signup and attendance |
| `game` | `play` teams, entries, drafts and posts and `play_private` ratings and home colours |
| `chat` | `comms` polls, votes, pending actions and admin state |
| `ingest`, `audit` | Imported history and audit log |
| `ledger`, `competition` | `finance` accounts and ledger, `league` squads and fixtures |

Primary keys carry their contract type with `.$type<…>()`. Both `ref` and `requiredRef` infer the referenced type. UUIDs without a foreign key and self-references declare it explicitly. Use selected rows directly and decode raw SQL projections that produce ids. Use `requireStored` for a missing required row, including a write that must return its id. A conflict that intentionally skips an insert can still return no row.

The package root exports the service and the tables used outside the package. The `./migration` entry keeps the migration runner and its filesystem access out of the web bundle. The `./testing` entry exports the test database. The migration command runs `script/migrate.ts` against `drizzle/`.

## packages/core

All ten layers use the module layout. The only entry points are `.` for the cross-workspace API and `./testing` for fixtures and test layers. Each domain module imports only from lower layers.

The `core` root module composes `CoreLayer`, its inferred service union and the two database test layers. The web runtime, scripts and tests supply the database at the edge. The `testing` module backs the public `./testing` entry so consumers never import from a test directory. Test helpers specific to core stay under `test`. The erase command lives in `script/erase.ts`.

| Layer | Module | Responsibility |
| --- | --- | --- |
| 1 | `@generic` | dates, text, locale, badges, errors, shared targets |
| 1 | `audit` | write the audit log |
| 1 | `post` | what the bot has posted: polls, lists, stale marks |
| 2 | `message` | turn a group message into facts, pure |
| 2 | `session` | one game: create, read, cancel, times, places |
| 2 | `venue` | places and their other names |
| 2 | `balance` | split players into fair teams, pure |
| 2 | `statistic` | participation and coverage |
| 3 | `person` | people, accounts, names, merge, erasure |
| 3 | `suggestion` | the likely next game |
| 4 | `community` | settings, linked groups, who may decide |
| 4 | `lineup` | stored squads and attendance |
| 5 | `alias` | nickname directory, link evidence, approved links and vote matching |
| 5 | `chat` | group write approval, Telegram delivery and game post edits |
| 6 | `signup` | poll templates, publication, forwarding and closure, votes, seats, guests and player lists |
| 7 | `record` | game entries and rules, results, ratings and player tiers |
| 7 | `schedule` | reschedule, delete or finish a game and notify its groups |
| 8 | `team` | assemble team inputs, propose and edit drafts, plan and publish line-ups |
| 9 | `action` | describe, propose, approve and run admin actions |
| 9 | `ingest` | read live group messages and store hand-posted squads |
| 10 | `group` | link, unlink and move groups and change posting and mention switches |

`post` owns the open-poll query used for suggestions. `person` owns names, and `lineup` owns the unsigned squad query and entry rows. The participation and erasure services each hide their internal SQL behind a private repository. Publishing and delivery claims share the same clock reading.

`AliasLayer` composes the directory and link services. `ChatService.write` checks permission again before each group write. It resolves the client per write because `handleUpdate` replaces it for each update to track sends and prevent a failed update from posting twice on replay. `PostDeliveryService` accepts a renderer for either kind of game post. `SignupLayer` composes the poll, seat, vote, signup and player list services. `PlayerListService.collect` collects list changes for a single request.

`RecordLayer` supplies `ResultService` to `GameRecordService` and the team editor. `ScheduleLayer` composes game changes, deletion, attendance and notices. `TeamLayer` uses a private `LineupRepository` for publication claims and squad writes. `LineupPasteService.parse` takes its message time from the Effect clock. Unreadable game entries, drafts and team settings produce a warning with a fixed code. Readers skip the entry or use the default settings. The teams screen offers to rebuild an unreadable draft. Only an explicit tap can replace that version.

`ActionLayer` composes action summaries, targets, notice previews, proposals, decisions and execution. `DecisionService.decide` checks the proposal and its preview before running the action. An unreadable payload produces a warning with the action id. `IngestService.groupMessage` matches live messages to games and uses `HandSquadService` for posted squads.

`group` stays apart from `community` because `action` reads the community and `GroupService` asks `ProposalService` to expire affected proposals when posting is enabled. `GroupService.move` migrates chat references in one transaction. The bot owns the state of an admin's open screen.

## packages/telegram

The three modules are independent. The only Rondo dependency is `@rondo/contracts`. Consumers use the package root and tests use `./testing`. The webhook registration command lives in `script/set-webhook.ts`.

| Module | Responsibility |
| --- | --- |
| `client` | grammY requests, retries, API failures, HTML formatting and test recording |
| `webhook` | Update schema, secret check and bot commands |
| `mini-app` | Launch data verification |

## packages/assistant

The root entry exports the assistant services and layers. Tests supply a model through `AssistantTestLayer` from `./testing`.

| Module | Responsibility |
| --- | --- |
| `@generic` | `AiGatewayService`, model settings, tool schemas and the SDK adapter |
| `conversation` | `ConversationService` loads, appends and clears private history |
| `place` | `PlaceService` extracts a venue from a poll title |
| `proposal` | `ToolProposalService` builds the session and admin tools that propose actions for confirmation |
| `assistant` (root) | `AssistantLayer` composes the services. `AssistantService` builds the prompt and tool set and runs a conversation turn |

History lookup and model generation share a 45-second deadline. The transaction body has five seconds to save proposals and history. Once commit starts, the assistant waits for its outcome. Place extraction has a separate four-second deadline. The SDK passes its abort signal to each tool. The turn owns those fibers and waits for cleanup. Only after the last model step succeeds does the assistant store the proposals and the history together in one transaction.

## packages/ingest-telegram

The four commands in `script/` compose the layers. No other workspace imports this package, so it has no public entry point.

`ImportService.importMessages` holds the community lock while it checks the chats, filters bot posts, builds the plan and calls `loadPlan`. After venue and live community checks, `loadPlan` opens one transaction. Services and repositories use `DbService` in the same fiber through the final provenance write. `SessionImportService` reads the main chat id once when loading sessions and passes it to the repository.

| Module | Responsibility |
| --- | --- |
| `@generic` | Read private operator files, validate the community config and decode import settings |
| `export` | Read Telegram Desktop exports, snapshots and additional Telethon chats |
| `plan` | Extract facts and combine games, forwards and votes across chats without database access |
| `import` | Match sessions and load community data, rosters, votes, prices, fixtures and provenance |
| `approval` | Compare or load approved links and game decisions |
| `rehearsal` | Collect counts before migration and compare the results of two imports on local Postgres |
| `ingestion` (root) | Run one import from files and write the optional review file |

## packages/bot

| Module | Responsibility | May import |
| --- | --- | --- |
| `@generic` | private chat, screens, texts, labels, callback and short id codecs | — |
| `dialog` | `DialogService` stores the open screen and checks revisions when taking input or consuming a draft | — |
| `notice` | tell owners, requesters and the approver | `@generic` |
| `board` | answer the phone board | `@generic` |
| `approval` | confirm, approve, outcome, poll preview | `notice` |
| `record` | record menu and group post | `board`, `notice` |
| `game` | list, card, create and edit a game | `approval`, `dialog`, `record` |
| `team` | teams editor and publishing | `approval`, `dialog`, `game`, `record` |
| `group` | linked groups, members, group messages, unknown places | `approval`, `dialog`, `notice` |
| `update` (root) | route an update, run scheduled jobs | all |

The `update` root composes `BotLayer`. The web runtime supplies core and the database, and each write resolves the current Telegram client. `UpdateLeaseService` tracks sends inside the claimed update. The router returns deferred work to the webhook caller after settling the lease.

`handleGameInput` hands the decoded teams draft and revision to `update`, which calls `TeamEntryService`. Typed guest additions and completed lineup pastes commit together with their game id in `comms.processed_update`. A paste awaiting an answer has no receipt. When Telegram retries the update, the bot reopens that game’s editor even if the admin has changed screens. The update handlers route menu taps, commands and typed input. Team handlers route editor taps and results.

`DialogService.write` checks the expected revision when one is supplied and saves unconditionally with `null`. `GameDraftService` prepares the draft and poll preview for `newGameScreen`. `GameActionService.confirmTap` reads the confirmation. `ReceiptService` saves completed revisions and `replyStale` shows the receipt or the stale screen when needed.

`ApprovalService` owns `showPoll` and `proposeToAdmin`. `DecisionOutcomeService` runs confirmed actions, asks the approver and handles the outcome. It removes proposal texts after 30 days. `AdminNoticeService.tellRequester` delivers the result to the requester.

Failure logs use `causeCodes` for error codes and static span names. `failureDetails` adds Telegram method, uncertainty and rate limit information. Keep error messages, descriptions and span attributes out of logs.

Each callback family (`m`, `n`, `c`, `g`, `r`, `t`, `act`) has one codec in `@generic`. Tests exercise both round trips and literal buttons from earlier messages.

## apps/web-app

| Module | Responsibility | May import |
| --- | --- | --- |
| `@generic` | words, launch bridge, clock text, styles | — |
| `landing` | public home page, pocket pitch, board demo and discovery metadata | `@generic`, `match`, `record` |
| `team` | team colours and marks | `@generic` |
| `match` | pitch, live field, clock, signal | `team` |
| `record` | the table of the evening | `team` |
| `board` | board page and offline store | `match`, `record`, `team` |
| `server` (root) | runtime, routes, secret check | `@rondo/{assistant,bot,core,db,telegram}` |

`src/app` keeps the thin Next.js routes. The home page and discovery routes import `landing`, the game page imports `board` and API routes import `server`. `LiveField` gets `store.change` as a prop, so `match` does not import `board`. Client modules import only `@rondo/board` and `@rondo/contracts`.

The import budget of the page is proven once in step 12: the client build contains no Postgres, grammY or Node code.
