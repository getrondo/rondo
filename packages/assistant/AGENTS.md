# @rondo/assistant

The [root rules](../../AGENTS.md) apply. The assistant builds prompts, reads history and exposes tools backed by core. Use the AI Gateway layer for model access. Tools propose writes for confirmation. Keep personal data and model payloads out of traces.

From the repository root run

```sh
bun run typecheck --filter=@rondo/assistant
bun run test --filter=@rondo/assistant
bun run lint
```
