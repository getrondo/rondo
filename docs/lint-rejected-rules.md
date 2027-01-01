# Lint audit — 2026-12-31

Bun 1.5.0 checks correctness, suspicious, pedantic and performance rules as errors with type information. Style and restriction are opt-in because their rules can conflict. Nursery is unstable. React, accessibility, React effect and Next rules apply to the web app. Vitest rules apply to tests. React performance rules assume manual memoization and JSDoc rules target published libraries, so neither plugin is enabled. Lingui is absent.

The counts below are diagnostics measured with the listed rules enabled before exceptions, including the old helper export removed by Knip. Count each Effect location once, even when several projects compile that source. Never add a suppression comment. After changing Bun, a plugin or Effect, repeat the audit through the root lint scripts and compare the pinned strict preset with `tsconfig.effect-rules.json`.

## Module layout

All workspaces now use the same file layout, naming, export and import checks. The Next.js framework export list names only the exports used in `src/app`, including the static route setting `maxDuration`. The web app uses native status outputs and a fieldset for the pitch selector. Its clock and launch state subscribe through `useSyncExternalStore`. The app needs no per-file React, accessibility or function-length overrides.

Core and DB cannot import the history importer. Bot keeps the private write gate in `packages/bot/src/@generic/service/private-chat.service.ts`. Rondo's own regexp, comment, service id, span name and guard rules cover every workspace except the vendored lint plugin, which follows its source.

The id test in `packages/contracts/test/@generic/ids.test.ts` uses conditional types to check swapped ids and plain strings during normal typechecking. It needs no suppression. The contracts testing entry follows the same export rules as other package entries.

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
| `unicorn/no-useless-switch-case` | 0 | Closed sets name each case and end in `satisfies never`, or use a complete `Record`. Open text keeps a fallback for unknown values. |
| `oxc/no-map-spread` | 2 | Object spread preserves immutability when mapping rows. |
| `react/react-in-jsx-scope` | 130 | Next uses the automatic JSX runtime. |
| `import/no-default-export` | 8 | Framework entries, configs and the plugin loader require defaults. |
| `max-lines-per-function` | 183 | Tests and service, repository, handler and layer factories form one scope by design. |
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

All 103 rules in the installed `@effect/tsgo` 0.79.0 strict preset and 28 additional rules are errors by default. The only override adds checks on services, programs and repositories. There are no per-file diagnostic exemptions. The Next plugin replaces inherited plugins, so lint uses the web Effect config. Every new tsconfig must be tracked. Test projects inherit the same diagnostics.

Browser storage failures become `None` through `Option.liftThrowable`. A failed request body read raises `RequestReadError`. Malformed JSON still follows the endpoint’s normal input validation.

The base uses bundler resolution. The plugin uses NodeNext now. ESNext.Iterator covers the existing iterator methods on the pinned runtime. Drizzle and Effect Schema use string enum members directly, so `erasableSyntaxOnly` stays off. Static environment access in framework configuration requires noPropertyAccessFromIndexSignature to stay off. Keep the existing Node 26.13.0 pin and TypeScript 6 alias during the migration.

The shared plugin’s source and fixtures retain upstream formatting. Rondo’s registry and local rules use the repository formatter. Local checks for service IDs, span names, imperative code, runners, shared guards and Telegram writes remain because the standard and Effect rules do not cover those scopes fully. In particular, running an effect from an ordinary service function or throwing outside a generator would escape the narrower Effect diagnostics.
