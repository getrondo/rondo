import type { toolRuntime } from '../runtime/tool.runtime.ts';
import type { ActionSchema, CommunityIdSchema, LocaleEnum } from '@rondo/contracts';
import type * as Effect from 'effect/Effect';

export interface ToolScopeInterface {
    readonly tool: Effect.Success<ReturnType<typeof toolRuntime>>;
    readonly communityId: typeof CommunityIdSchema.Type;
    readonly tgUserId: bigint;
    readonly locale: LocaleEnum;
    readonly timezone: string;
    readonly proposals: { readonly action: typeof ActionSchema.Type; readonly summary: string }[];
}
