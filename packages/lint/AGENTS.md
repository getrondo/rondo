# @rondo/lint

The [root rules](../../AGENTS.md) apply. The plugin root registers naming, structure and Rondo rules. The vendored rule sources and tests retain upstream formatting. Put local rules in `src/rondo/rule` and register them in `src/plugin/constant/plugin.constant.ts`. Exercise valid and invalid paths through `createRuleTester` in `test/rondo`. Keep path resolution anchored at the lint working directory.

From the repository root run

```sh
bun run typecheck --filter=@rondo/lint
bun run test --filter=@rondo/lint
bun run lint
```
