import { isDefined } from '@rnw-community/shared';
import { generateText, isStepCount, RetryError, type LanguageModel, type ModelMessage, type ToolSet } from 'ai';
import * as Effect from 'effect/Effect';

import { assistantModel } from '../constant/assistant-model.constant.ts';
import { AssistantUnavailableError } from '../error/assistant-unavailable.error.ts';

export const makeGateway = (model: LanguageModel) => {
    const generate = Effect.fn('AiGatewayService.generate')(function* (input: {
        readonly instructions: string;
        readonly messages: ModelMessage[];
        readonly tools?: ToolSet;
        readonly maxOutputTokens: number;
    }) {
        const result = yield* Effect.tryPromise({
            try: signal =>
                generateText({
                    model,
                    instructions: input.instructions,
                    messages: input.messages,
                    ...(isDefined(input.tools) ? { tools: input.tools, stopWhen: isStepCount(assistantModel.maxSteps) } : {}),
                    abortSignal: signal,
                    maxOutputTokens: input.maxOutputTokens,
                    providerOptions: { gateway: { models: [...assistantModel.fallbackGatewayIds] } }
                }),
            catch: cause => AssistantUnavailableError.make({ cause: RetryError.isInstance(cause) ? cause.lastError : cause })
        });
        if (result.finishReason === 'error' || result.finishReason === 'interrupted') {
            return yield* AssistantUnavailableError.make({ cause: result.finishReason });
        }

        return result.text.trim();
    });

    return { generate };
};
