# @rondo/assistant

The [root rules](../../AGENTS.md) apply. The assistant builds prompts, reads history and exposes tools backed by core. Use `AssistantLayer` with `AiGatewayService.layer` for model access and `AssistantTestLayer` from `@rondo/assistant/testing` for tests. Tools propose writes for confirmation. Keep personal data and model payloads out of traces.

From the repository root run

```sh
bun run typecheck --filter=@rondo/assistant
bun run test --filter=@rondo/assistant
bun run lint
```
