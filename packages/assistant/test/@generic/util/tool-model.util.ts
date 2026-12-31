import { MockLanguageModelV4 } from 'ai/test';

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };

export const toolModel = (
    ...calls: readonly {
        readonly toolName: string;
        readonly input: Readonly<Record<string, unknown>>;
        readonly finishReason?: 'error' | 'tool-calls';
    }[]
) =>
    new MockLanguageModelV4({
        doGenerate: [
            ...calls.map(({ toolName, input, finishReason = 'tool-calls' }, index) => ({
                content: [{ type: 'tool-call' as const, toolCallId: `call-${index}`, toolName, input: JSON.stringify(input) }],
                finishReason: { unified: finishReason, raw: finishReason },
                usage,
                warnings: []
            })),
            {
                content: [{ type: 'text', text: 'ok' }],
                finishReason: { unified: 'stop', raw: 'end_turn' },
                usage,
                warnings: []
            }
        ]
    });
