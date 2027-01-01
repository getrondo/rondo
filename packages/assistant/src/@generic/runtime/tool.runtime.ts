import { ActionFailedError, causeCodes } from '@rondo/core';
import { tool } from 'ai';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as FiberSet from 'effect/FiberSet';
import * as Schema from 'effect/Schema';

import type { CommunityIdType } from '@rondo/contracts';

export const toolRuntime = Effect.fn('Assistant.toolRuntime')(function* (communityId: CommunityIdType) {
    const run = yield* FiberSet.makeRuntimePromise();

    return <Input extends Schema.Codec<unknown>, Failure>(definition: {
        readonly description: string;
        readonly inputSchema: Input;
        readonly execute: (input: Input['Type']) => Effect.Effect<unknown, Failure>;
    }) =>
        tool<Input['Type'], unknown, Record<string, unknown>>({
            description: definition.description,
            inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(definition.inputSchema)),
            execute: (input, { abortSignal }) =>
                run(
                    Effect.suspend(() => (abortSignal?.aborted === true ? Effect.interrupt : definition.execute(input))).pipe(
                        Effect.catchCause(cause => {
                            const error = Cause.squash(cause);
                            // The SDK reports input validation details so the model can correct its own arguments
                            const code = Schema.is(ActionFailedError)(error) ? error.failure.code : 'unexpected';

                            return Effect.logWarning('assistant_tool_failed', causeCodes(cause), { communityId, code }).pipe(
                                Effect.as({ error: code })
                            );
                        })
                    ),
                    { signal: abortSignal }
                )
        });
});
