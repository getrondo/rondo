# Lint audit — 2026-12-31

Bun 1.5.0 checks correctness, suspicious, pedantic and performance rules as errors with type information. Style and restriction are opt-in because their rules can conflict. Nursery is unstable. React, accessibility, React effect and Next rules apply to the web app. Vitest rules apply to tests. React performance rules assume manual memoization and JSDoc rules target published libraries, so neither plugin is enabled. Lingui is absent.

The counts below are diagnostics measured with the listed rules enabled before exceptions, including the old helper export removed by Knip. Count each Effect location once, even when several projects compile that source. Keep the final two overrides in `.oxlintrc.json` shrink-only. Remove rows marked **to fix** when the corresponding code moves. Never add a suppression comment. After changing Bun, a plugin or Effect, repeat the audit through the root lint scripts and compare the pinned strict preset with `tsconfig.effect-rules.json`.

## Migration

| Rule | Hits | Reason |
| --- | ---: | --- |
| `architecture/file-layout` | 498 | **to fix** — four old workspaces still have layer folders, loose files and flat tests. |
| `architecture/export-matches-file-name` | 1,009 | **to fix** — rename entities together with their files. |
| `architecture/one-export-per-file` | 828 | **to fix** — split grouped exports when updating consumers. |
| `architecture/import-ending` | 1,681 | **to fix** — add extensions in the import rewrite for each move. |
| `architecture/no-barrel` | 5 | **to fix** — replace legacy test support re-exports. |
| `architecture/workspace-name` | 32 | **to fix** — the existing web folder and deployment settings move together. |
| `architecture/module-boundaries` | 1,404 | **to fix** — the listed files import wildcard subpaths. Declare package entry points and remove callers from the last override as they migrate. |

The old core and DB ban on importer dependencies also runs independently of the temporary boundary list. New files in the four old workspaces still require layout review. The core and lint workspaces have no migration exemptions. Rondo's own regexp, comment, service id, span name and guard rules cover every workspace except the vendored lint plugin, which follows its source.

## Bun rules

| Rule | Hits | Reason and scope |
| --- | ---: | --- |
| `typescript/prefer-readonly-parameter-types` | 2,060 | External SDK, Node and Effect types cannot all be deeply readonly. |
| `typescript/strict-boolean-expressions` | 18 | Truthiness is intentional for some optional values. Unchecked indexing remains strict. |
| `eslint/require-unicode-regexp` | 184 | Switching regexp mode can change matching and captured values. |
| `eslint/require-await` | 0 | The TypeScript rule understands promises. |
| `eslint/no-negated-condition` | 0 | Duplicates the Unicorn rule. |
| `eslint/no-unused-labels` | 0 | All labels are banned. |
| `eslint/block-scoped-var` | 0 | All var declarations are banned. |
| `typescript/ban-types` | 0 | Covered by the narrower empty-object, wrapper-object and unsafe-function rules. |
| `unicorn/no-array-callback-reference` | 33 | Library combinators also use methods named map and filter. |
| `unicorn/no-useless-switch-case` | 0 | Explicit cases preserve exhaustiveness when defaults share a branch. |
| `oxc/no-map-spread` | 2 | Object spread preserves immutability when mapping rows. |
| `react/react-in-jsx-scope` | 130 | Next uses the automatic JSX runtime. |
| `import/no-default-export` | 8 | Framework entries, configs and the plugin loader require defaults. |
| `max-lines-per-function` | 183 | Tests and service, repository, handler and layer factories form one scope by design. |
| `max-lines-per-function` | 17 | **to fix** — 12 named source files still combine multiple operations. |
| `max-lines` | 5 | **to fix** — split the five long test scenarios by capability without weakening assertions. |
| `max-params` | 100 | **to fix** — reduce legacy signatures during service extraction without moving parameters into option bags. |
| `import/max-dependencies` | 40 | **to fix** — review imports after moving each composition point and splitting grouped logic. |
| `unicorn/consistent-function-scoping` | 58 | **to fix** — review nested helpers while moving code so ownership and closures stay correct. |
| `typescript/prefer-nullish-coalescing` | 1 | Import page ordering maps the empty capture in messages.html to page one. Nullish coalescing changes it to zero. |
| `jsx-a11y/prefer-tag-over-role` | 4 | **to fix** — review board semantics and appearance together with keyboard and assistive technology coverage. |
| `react/set-state-in-effect` | 1 | **to fix** — preserve board initialization timing when moving state. |
| `react/purity` | 1 | **to fix** — move clock sampling out of live field rendering with timing coverage. |
| `react-effect/no-initialize-state` | 1 | **to fix** — verify the initial game board state across hydration. |
| `react-effect/no-external-store-subscription` | 1 | **to fix** — test clock subscription and cleanup across visibility changes. |
| `react-effect/no-adjust-state-on-prop-change` | 1 | **to fix** — preserve the clock’s running and paused transitions. |
| `react-effect/no-event-handler` | 2 | **to fix** — verify the clock’s event ordering before moving handlers. |
| `vitest/no-conditional-in-test` | 69 | **to fix** — nine files exercise branching scenarios, including generated inputs. Split cases with equivalent coverage. |
| `vitest/no-standalone-expect` | 2 | Two Effect test helpers assert database preconditions outside the test callback. The other test blocks are registered by name. |
| `typescript/no-unsafe-member-access` | 40 | Plain JavaScript policy scripts have no TypeScript annotations. |
| `typescript/no-unsafe-assignment` | 11 | Same JavaScript boundary. |
| `typescript/no-unsafe-call` | 22 | Same JavaScript boundary. |
| `typescript/no-unsafe-argument` | 9 | Same JavaScript boundary. |
| `typescript/no-unsafe-return` | 7 | Same JavaScript boundary. |
| `no-await-in-loop` | 0 | Repository scripts may need sequential operations. |
| `no-console` | 0 | Repository command-line scripts may print results. |
| `architecture/telegram-write-gate` | 28 | Only the group gate and private-chat helpers can perform direct writes. |

## Effect and compiler settings

The [board contract](architecture/modules.md) uses Effect 4.2.1's unstable HTTP API. The strict preset reported 11 uses. The API list names only `HttpApiEndpoint.post`, `HttpApiSchema.status`, `HttpApiSchema.Empty` and the test reflection APIs `HttpApi.make`, `HttpApiGroup.make`, `HttpApi.reflect` and `HttpApiSchema.isNoContent`. Keep `unstableApiUsage` enabled and check the response fixtures on upgrades.

All 103 rules in the installed `@effect/tsgo` 0.79.0 strict preset and 28 additional rules are errors by default. Per-file overrides affect only the diagnostics listed below. The Next plugin replaces inherited plugins, so lint uses the web Effect config. Every new tsconfig must be tracked. Test projects inherit the same diagnostics.

| Rule | Hits | Reason |
| --- | ---: | --- |
| `allOfMapToForEach` | 42 | **to fix** — verify evaluation order and failure behaviour during traversal rewrites. |
| `effectTryWithoutCatch` | 4 | **to fix** — define provider and web boundary failure types before replacing generic errors. |
| `globalDateInEffect` | 164 | **to fix** — separate fixed fixture dates from time reads when moving tests. |
| `missingConcurrencyOption` | 57 | **to fix** — preserve sequential database and Telegram operations explicitly during migration. |
| `strictEffectProvide` | 7 | **to fix** — existing tests provide shared layers with extra dependencies. |
| `yieldInCallArgument` | 138 | **to fix** — move inline test effects to named steps when splitting suites. |

The base keeps bundler resolution until legacy imports have endings. The plugin uses NodeNext now. ESNext.Iterator covers the existing iterator methods on the pinned runtime. String enums require erasableSyntaxOnly to stay off. Static environment access in framework configuration requires noPropertyAccessFromIndexSignature to stay off. Keep the existing Node 26.13.0 pin and TypeScript 6 alias during the migration.

The shared plugin’s source and fixtures retain upstream formatting. Rondo’s registry and local rules use the repository formatter. Local checks for service IDs, span names, imperative code, runners, shared guards and Telegram writes remain because the standard and Effect rules do not cover those scopes fully. In particular, running an effect from an ordinary service function or throwing outside a generator would escape the narrower Effect diagnostics.
