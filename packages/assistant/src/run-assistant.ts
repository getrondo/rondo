import { isNotEmptyString } from '@rnw-community/shared';
import { generateText, isStepCount } from 'ai';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';

import { appendHistory, loadHistory } from './history/conversation.repository';
import { ASSISTANT_MODEL } from './model/assistant-model.constant';
import { buildSystemPrompt, type PromptContext } from './prompt/system.prompt';
import { AiGateway } from './service/ai-gateway.service';
import { buildTools, type ToolRunner } from './tools/build-tools';

import type { ToolScope } from './tools/propose';
import type { LocaleEnum } from '@rondo/contracts';
import type { CoreServicesType } from '@rondo/core';
import type { DbService } from '@rondo/db';
import type { TelegramService } from '@rondo/telegram';

export interface AssistantRequest {
    readonly communityId: string;
    readonly tgUserId: bigint;
    readonly locale: `${LocaleEnum}`;
    readonly prompt: PromptContext;
    readonly userText: string;
}

interface AssistantReply {
    readonly text: string;
    readonly proposals: readonly { readonly actionId: string; readonly summary: string }[];
}

const firstLine = (cause: Cause.Cause<unknown>): string => Cause.pretty(cause).split('\n')[0] ?? 'error';

export const runAssistant = Effect.fn('Assistant.run')(function* (request: AssistantRequest) {
    const gateway = yield* AiGateway;
    const context = yield* Effect.context<DbService | CoreServicesType | TelegramService>();
    const history = yield* loadHistory(request.tgUserId);
    const scope: ToolScope = { communityId: request.communityId, tgUserId: request.tgUserId, locale: request.locale, proposals: [] };
    const run: ToolRunner = async effect =>
        await Effect.runPromiseWith(context)(
            effect.pipe(
                Effect.tapCause(cause => Effect.logWarning(`[assistant] tool failed ${firstLine(cause)}`)),
                Effect.catchCause(cause => Effect.succeed({ error: firstLine(cause) }))
            )
        );

    const tools = yield* buildTools(scope, run);
    const result = yield* Effect.tryPromise(
        async () =>
            await generateText({
                model: gateway(ASSISTANT_MODEL.gatewayId),
                instructions: buildSystemPrompt(request.prompt),
                messages: [...history, { role: 'user', content: request.userText }],
                tools,
                stopWhen: isStepCount(ASSISTANT_MODEL.maxSteps),
                abortSignal: AbortSignal.timeout(45_000),
                maxOutputTokens: ASSISTANT_MODEL.maxOutputTokens,
                providerOptions: { gateway: { models: [...ASSISTANT_MODEL.fallbackGatewayIds] } }
            })
    );
    const text = result.text.trim();

    yield* appendHistory(request.tgUserId, [
        { role: 'user', content: request.userText },
        { role: 'assistant', content: isNotEmptyString(text) ? text : '…' }
    ]);

    return { text, proposals: scope.proposals } satisfies AssistantReply;
});
